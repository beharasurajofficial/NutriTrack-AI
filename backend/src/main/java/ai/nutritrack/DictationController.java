package ai.nutritrack;

import java.io.IOException;
import java.security.Principal;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import software.amazon.awssdk.core.SdkBytes;
import software.amazon.awssdk.core.async.SdkPublisher;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.transcribestreaming.TranscribeStreamingAsyncClient;
import software.amazon.awssdk.services.transcribestreaming.model.AudioEvent;
import software.amazon.awssdk.services.transcribestreaming.model.AudioStream;
import software.amazon.awssdk.services.transcribestreaming.model.LanguageCode;
import software.amazon.awssdk.services.transcribestreaming.model.MediaEncoding;
import software.amazon.awssdk.services.transcribestreaming.model.StartStreamTranscriptionRequest;
import software.amazon.awssdk.services.transcribestreaming.model.StartStreamTranscriptionResponseHandler;
import software.amazon.awssdk.services.transcribestreaming.model.TranscriptEvent;

@RestController
class DictationController {
    private static final Logger log = LoggerFactory.getLogger(DictationController.class);
    private static final int MAX_SECONDS = 15;
    private final AiQuota quota;
    private final String mode;
    private final TranscribeStreamingAsyncClient client;
    private final Semaphore inFlight = new Semaphore(1);

    DictationController(AiQuota quota, @Value("${PILOT_TRANSCRIBE_MODE:disabled}") String mode) {
        this.quota = quota;
        this.mode = mode;
        this.client = "aws".equals(mode) ? TranscribeStreamingAsyncClient.builder()
            .region(Region.AP_SOUTH_1)
            .overrideConfiguration(c -> c.apiCallTimeout(Duration.ofSeconds(35)))
            .build() : null;
    }

    @jakarta.annotation.PreDestroy
    void close() { if (client != null) client.close(); }

    @PostMapping(value="/api/v1/dictation", consumes="multipart/form-data")
    Transcript dictate(Principal principal, @RequestParam MultipartFile audio, @RequestParam int sampleRate) {
        long size = audio.getSize();
        if (sampleRate < 16000 || sampleRate > 48000 || size < sampleRate / 5L
                || size > (long) sampleRate * 2 * MAX_SECONDS || size % 2 != 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid short PCM recording");
        }
        if (!inFlight.tryAcquire()) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Dictation is busy");
        try {
            if (client == null && !"mock".equals(mode)) throw unavailable();
            byte[] pcm = audio.getBytes();
            quota.reserve(principal.getName());
            return new Transcript("mock".equals(mode) ? "rice and dal" : transcribe(pcm, sampleRate));
        } catch (IOException failure) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Recording could not be read");
        } finally {
            inFlight.release();
        }
    }

    private String transcribe(byte[] pcm, int sampleRate) {
        List<AudioStream> chunks = new ArrayList<>();
        int chunkSize = sampleRate / 10 * 2;
        for (int offset = 0; offset < pcm.length; offset += chunkSize) {
            chunks.add(AudioEvent.builder().audioChunk(SdkBytes.fromByteArray(
                Arrays.copyOfRange(pcm, offset, Math.min(offset + chunkSize, pcm.length)))).build());
        }
        StringBuilder text = new StringBuilder();
        var handler = StartStreamTranscriptionResponseHandler.builder()
            .onResponse(response -> {})
            .onError(error -> {})
            .onComplete(() -> {})
            .subscriber(event -> {
                if (event instanceof TranscriptEvent transcript) {
                    for (var result : transcript.transcript().results()) {
                        if (!Boolean.TRUE.equals(result.isPartial()) && !result.alternatives().isEmpty()) {
                            text.append(result.alternatives().getFirst().transcript()).append(' ');
                        }
                    }
                }
            }).build();
        var request = StartStreamTranscriptionRequest.builder().languageCode(LanguageCode.EN_IN)
            .mediaEncoding(MediaEncoding.PCM).mediaSampleRateHertz(sampleRate).build();
        java.util.concurrent.CompletableFuture<Void> pending;
        try {
            pending = client.startStreamTranscription(request, SdkPublisher.fromIterable(chunks), handler);
        } catch (RuntimeException failure) {
            log.warn("DICTATION_PROVIDER_FAILED type={}", failure.getClass().getSimpleName());
            throw unavailable();
        }
        try {
            pending.get(35, TimeUnit.SECONDS);
            String result = text.toString().strip();
            return result.substring(0, Math.min(result.length(), 500));
        } catch (InterruptedException failure) {
            Thread.currentThread().interrupt();
            pending.cancel(true);
            throw unavailable();
        } catch (java.util.concurrent.ExecutionException | java.util.concurrent.TimeoutException failure) {
            pending.cancel(true);
            log.warn("DICTATION_PROVIDER_FAILED type={}", failure.getClass().getSimpleName());
            throw unavailable();
        }
    }

    private ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Dictation unavailable");
    }

    record Transcript(String text) {}
}

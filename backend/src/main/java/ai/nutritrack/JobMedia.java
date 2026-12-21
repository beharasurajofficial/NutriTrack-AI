package ai.nutritrack;

import java.time.Duration;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

@Service
class JobMedia {
    private final String bucket;
    private final S3Client client;
    private final S3Presigner signer;

    JobMedia(@Value("${PILOT_MEDIA_BUCKET:}") String bucket) {
        this.bucket = bucket;
        client = bucket.isBlank() ? null : S3Client.builder().region(Region.AP_SOUTH_1)
            .overrideConfiguration(config -> config.apiCallTimeout(Duration.ofSeconds(15))).build();
        signer = bucket.isBlank() ? null : S3Presigner.builder().region(Region.AP_SOUTH_1).build();
    }

    boolean enabled() {
        return client != null;
    }

    String store(byte[] jpeg) {
        String key = "meal-media/" + UUID.randomUUID() + ".jpg";
        client.putObject(request -> request.bucket(bucket).key(key).contentType("image/jpeg")
            .serverSideEncryption(ServerSideEncryption.AES256), RequestBody.fromBytes(jpeg));
        return key;
    }

    String link(String key) {
        return signer.presignGetObject(request -> request.signatureDuration(Duration.ofMinutes(2))
            .getObjectRequest(get -> get.bucket(bucket).key(key).responseCacheControl("private, no-store")))
            .url().toString();
    }

    byte[] read(String key) {
        return client.getObjectAsBytes(request -> request.bucket(bucket).key(key)).asByteArray();
    }

    void delete(String key) {
        if (key != null && enabled()) client.deleteObject(request -> request.bucket(bucket).key(key));
    }

    @jakarta.annotation.PreDestroy
    void close() {
        if (client != null) client.close();
        if (signer != null) signer.close();
    }
}

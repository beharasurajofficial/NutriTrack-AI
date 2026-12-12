package ai.nutritrack;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Set;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.springframework.http.HttpStatus;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

final class PhotoPreparation {
    private static final Set<String> FORMATS = Set.of("jpeg", "png");
    private static final long MAX_PIXELS = 30_000_000L;
    private static final int MAX_SIDE = 1200;

    private PhotoPreparation() {}

    static byte[] normalize(MultipartFile photo) {
        try (var input = new MemoryCacheImageInputStream(photo.getInputStream())) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) {
                throw invalidPhoto();
            }
            ImageReader reader = readers.next();
            try {
                if (!FORMATS.contains(reader.getFormatName().toLowerCase(java.util.Locale.ROOT))) {
                    throw invalidPhoto();
                }
                reader.setInput(input, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || (long) width * height > MAX_PIXELS) {
                    throw invalidPhoto();
                }
                int sampling = Math.max(1, (Math.max(width, height) + MAX_SIDE - 1) / MAX_SIDE);
                var params = reader.getDefaultReadParam();
                params.setSourceSubsampling(sampling, sampling, 0, 0);
                BufferedImage decoded = reader.read(0, params);
                var rgb = new BufferedImage(decoded.getWidth(), decoded.getHeight(), BufferedImage.TYPE_INT_RGB);
                Graphics2D graphics = rgb.createGraphics();
                try {
                    graphics.drawImage(decoded, 0, 0, Color.WHITE, null);
                } finally {
                    graphics.dispose();
                }
                try (var output = new ByteArrayOutputStream()) {
                    ImageIO.write(rgb, "jpeg", output);
                    return output.toByteArray();
                }
            } finally {
                reader.dispose();
            }
        } catch (IOException | IllegalArgumentException exception) {
            throw invalidPhoto();
        }
    }

    private static ResponseStatusException invalidPhoto() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid JPEG or PNG photo");
    }
}

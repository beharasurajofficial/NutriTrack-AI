package ai.nutritrack;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.Principal;
import java.util.Locale;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.springframework.http.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/profile/avatar")
class ProfileAvatarController {
    private final JdbcClient db;

    ProfileAvatarController(JdbcClient db) { this.db = db; }

    @GetMapping
    Avatar get(Principal principal) {
        return db.sql("SELECT preset, photo IS NOT NULL AS photo, version FROM profile_avatars WHERE owner=:owner")
            .param("owner",principal.getName()).query(Avatar.class).optional().orElse(new Avatar(null,false,null));
    }

    @PutMapping
    Avatar setPreset(Principal principal,@Valid @RequestBody Preset input) {
        db.sql("""
            INSERT INTO profile_avatars(owner,preset) VALUES (:owner,:preset)
            ON CONFLICT(owner) DO UPDATE SET preset=excluded.preset,photo=NULL,version=gen_random_uuid()
            """).param("owner",principal.getName()).param("preset",input.preset()).update();
        return get(principal);
    }

    @PostMapping(consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    Avatar upload(Principal principal,@RequestParam("photo") MultipartFile file) throws IOException {
        if (file.isEmpty() || file.getSize()>4*1024*1024)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Choose a JPEG or PNG under 4 MB");
        byte[] image = normalize(file.getBytes());
        db.sql("""
            INSERT INTO profile_avatars(owner,photo) VALUES (:owner,:photo)
            ON CONFLICT(owner) DO UPDATE SET preset=NULL,photo=excluded.photo,version=gen_random_uuid()
            """).param("owner",principal.getName()).param("photo",image).update();
        return get(principal);
    }

    @GetMapping(value="/image",produces=MediaType.IMAGE_JPEG_VALUE)
    ResponseEntity<byte[]> photo(Principal principal) {
        byte[] image=db.sql("SELECT photo FROM profile_avatars WHERE owner=:owner AND photo IS NOT NULL")
            .param("owner",principal.getName()).query((rs,index)->rs.getBytes(1)).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.IMAGE_JPEG).body(image);
    }

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void remove(Principal principal) {
        db.sql("DELETE FROM profile_avatars WHERE owner=:owner").param("owner",principal.getName()).update();
    }

    static byte[] normalize(byte[] source) {
        try (var stream=ImageIO.createImageInputStream(new ByteArrayInputStream(source))) {
            if (stream==null) throw new IOException("Unsupported image");
            var readers=ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) throw new IOException("Unsupported image");
            var reader=readers.next();
            BufferedImage image;
            try {
                reader.setInput(stream,true,true);
                String format=reader.getFormatName().toLowerCase(Locale.ROOT);
                int width=reader.getWidth(0), height=reader.getHeight(0);
                if (!(format.equals("jpeg") || format.equals("png")) || width<1 || height<1 || (long)width*height>20_000_000)
                    throw new IOException("Unsupported image");
                image=reader.read(0);
            } finally { reader.dispose(); }
            int size=Math.min(image.getWidth(),image.getHeight());
            int x=(image.getWidth()-size)/2, y=(image.getHeight()-size)/2;
            BufferedImage normalized=new BufferedImage(256,256,BufferedImage.TYPE_INT_RGB);
            var graphics=normalized.createGraphics();
            try {
                graphics.setColor(Color.WHITE);
                graphics.fillRect(0,0,256,256);
                graphics.setRenderingHint(java.awt.RenderingHints.KEY_INTERPOLATION,java.awt.RenderingHints.VALUE_INTERPOLATION_BICUBIC);
                graphics.drawImage(image,0,0,256,256,x,y,x+size,y+size,null);
            } finally { graphics.dispose(); }
            ByteArrayOutputStream output=new ByteArrayOutputStream();
            if (!ImageIO.write(normalized,"JPEG",output)) throw new IOException("Encoding failed");
            return output.toByteArray();
        } catch (IOException | RuntimeException failure) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Choose a valid JPEG or PNG photo",failure);
        }
    }

    record Avatar(String preset,boolean photo,UUID version) {}
    record Preset(@NotNull @Pattern(regexp="leaf|sun|mountain|ocean") String preset) {}
}

from io import BytesIO

import cv2
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_PHOTO_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 30_000_000
MAX_SIDE = 1200


class InvalidPhoto(ValueError):
    pass


def prepare_photo(content: bytes) -> tuple[bytes, str]:
    try:
        with Image.open(BytesIO(content), formats=["JPEG", "PNG"]) as source:
            if source.width * source.height > MAX_PIXELS:
                raise InvalidPhoto("Photo contains too many pixels")
            source.draft("RGB", (MAX_SIDE, MAX_SIDE))
            photo = ImageOps.exif_transpose(source)
            photo.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            if "A" in photo.getbands() or "transparency" in photo.info:
                rgba = photo.convert("RGBA")
                rgb = Image.new("RGB", photo.size, "white")
                rgb.paste(rgba, mask=rgba.getchannel("A"))
            else:
                rgb = photo.convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise InvalidPhoto("Invalid JPEG or PNG photo") from exc

    grayscale = cv2.cvtColor(np.asarray(rgb), cv2.COLOR_RGB2GRAY)
    warning = "The photo is dark; verify the estimate against the original meal." if grayscale.mean() < 35 else ""
    # Create a fresh image so encoder metadata from the original file is not carried forward.
    clean = Image.fromarray(np.asarray(rgb))
    output = BytesIO()
    clean.save(output, format="JPEG", quality=85)
    return output.getvalue(), warning

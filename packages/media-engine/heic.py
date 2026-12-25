"""Turns an iPhone photo (HEIC) into a JPEG on Linux and Windows. macOS uses its own `sips` instead. Usage: heic.py photo.heic out.jpg"""
import sys
from PIL import Image, ImageOps
from pillow_heif import register_heif_opener

register_heif_opener()
with Image.open(sys.argv[1]) as photo:
    upright = ImageOps.exif_transpose(photo)
    upright.convert("RGB").save(sys.argv[2], "JPEG", quality=95, icc_profile=photo.info.get("icc_profile"))

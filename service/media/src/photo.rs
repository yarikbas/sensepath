//! Pure image work: no network, no storage. Everything here is deterministic, so a photo
//! processed twice (Kafka may deliver an event again) gives byte-for-byte the same result.

use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::codecs::webp::WebPEncoder;
use image::imageops::{self, FilterType};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, RgbImage};

/// What `media` accepts. The defaults suit phone photos.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// Shorter side below this has too little detail to learn from.
    pub min_side: u32,
    /// Bigger pictures are refused before decoding (a 15 MB file can unpack to gigabytes).
    pub max_pixels: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            min_side: 32,
            max_pixels: 50_000_000,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Rejection {
    #[error("not a JPEG, PNG or WebP picture, or the file is damaged")]
    Unreadable,
    #[error("the picture is too small")]
    TooSmall,
    #[error("the picture has too many pixels")]
    TooLarge,
}

/// Area of a picture in pixels, origin at the top-left corner.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

/// A decoded photo, already turned upright. Metadata is never carried over.
pub struct Photo {
    image: RgbImage,
    format: ImageFormat,
}

const JPEG_QUALITY: u8 = 90;
const THUMBNAIL_QUALITY: u8 = 80;

impl std::fmt::Debug for Photo {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "Photo({}x{} {:?})",
            self.width(),
            self.height(),
            self.format
        )
    }
}

impl Photo {
    pub fn decode(bytes: &[u8], limits: &Limits) -> Result<Self, Rejection> {
        let reader = ImageReader::new(Cursor::new(bytes))
            .with_guessed_format()
            .map_err(|_| Rejection::Unreadable)?;
        let format = match reader.format() {
            Some(f @ (ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::WebP)) => f,
            _ => return Err(Rejection::Unreadable),
        };
        let mut decoder = reader.into_decoder().map_err(|_| Rejection::Unreadable)?;

        let (width, height) = decoder.dimensions();
        if u64::from(width) * u64::from(height) > limits.max_pixels {
            return Err(Rejection::TooLarge);
        }
        if width.min(height) < limits.min_side {
            return Err(Rejection::TooSmall);
        }

        let orientation = decoder.orientation().map_err(|_| Rejection::Unreadable)?;
        let mut image = DynamicImage::from_decoder(decoder).map_err(|_| Rejection::Unreadable)?;
        image.apply_orientation(orientation);
        // Transparency is dropped: training pictures are plain RGB.
        Ok(Self {
            image: image.into_rgb8(),
            format,
        })
    }

    pub fn width(&self) -> u32 {
        self.image.width()
    }

    pub fn height(&self) -> u32 {
        self.image.height()
    }

    pub fn image(&self) -> &RgbImage {
        &self.image
    }

    pub fn content_type(&self) -> &'static str {
        self.format.to_mime_type()
    }

    /// The cleaned file in the original format. The encoders write pixels only: no EXIF, no GPS.
    pub fn encode(&self) -> image::ImageResult<Vec<u8>> {
        let mut out = Vec::new();
        match self.format {
            ImageFormat::Png => self.image.write_with_encoder(PngEncoder::new(&mut out))?,
            ImageFormat::WebP => self
                .image
                .write_with_encoder(WebPEncoder::new_lossless(&mut out))?,
            _ => self
                .image
                .write_with_encoder(JpegEncoder::new_with_quality(&mut out, JPEG_QUALITY))?,
        }
        Ok(out)
    }

    /// JPEG preview whose longer side is at most `max_side` (never enlarged).
    pub fn thumbnail(&self, max_side: u32) -> image::ImageResult<Vec<u8>> {
        let (w, h) = (self.width(), self.height());
        let small = if w.max(h) <= max_side {
            self.image.clone()
        } else {
            let scale = f64::from(max_side) / f64::from(w.max(h));
            let size = |side: u32| ((f64::from(side) * scale).round() as u32).max(1);
            imageops::resize(&self.image, size(w), size(h), FilterType::Triangle)
        };
        let mut out = Vec::new();
        small.write_with_encoder(JpegEncoder::new_with_quality(&mut out, THUMBNAIL_QUALITY))?;
        Ok(out)
    }

    /// 64-bit difference hash ("dHash"): shrink to 9x8 grey pixels and record, for each pair of
    /// neighbours, whether brightness rises. Survives resizing and re-compression.
    pub fn perceptual_hash(&self) -> u64 {
        let grey = DynamicImage::ImageRgb8(self.image.clone()).into_luma8();
        let small = imageops::resize(&grey, 9, 8, FilterType::Triangle);
        let mut hash = 0u64;
        for y in 0..8 {
            for x in 0..8 {
                hash <<= 1;
                if small.get_pixel(x, y)[0] < small.get_pixel(x + 1, y)[0] {
                    hash |= 1;
                }
            }
        }
        hash
    }

    /// Pixelates each region (plus a margin) into coarse blocks, so a face can't be recognised
    /// or restored. Regions are clipped to the picture.
    pub fn obscure(&mut self, regions: &[Rect]) {
        for region in regions {
            let Some(area) = self.grow_and_clip(region) else {
                continue;
            };
            // About six blocks across the longer side: a shape is left, an identity is not.
            let block = (area.width.max(area.height) / 6).max(8);
            let mut by = area.y;
            while by < area.y + area.height {
                let bh = block.min(area.y + area.height - by);
                let mut bx = area.x;
                while bx < area.x + area.width {
                    let bw = block.min(area.x + area.width - bx);
                    self.fill_with_average(Rect {
                        x: bx,
                        y: by,
                        width: bw,
                        height: bh,
                    });
                    bx += bw;
                }
                by += bh;
            }
        }
    }

    fn grow_and_clip(&self, r: &Rect) -> Option<Rect> {
        // Detectors box the face tightly; hair and ears identify people too.
        let (mx, my) = (r.width / 10, r.height / 10);
        let x0 = r.x.saturating_sub(mx);
        let y0 = r.y.saturating_sub(my);
        let x1 =
            r.x.saturating_add(r.width)
                .saturating_add(mx)
                .min(self.width());
        let y1 =
            r.y.saturating_add(r.height)
                .saturating_add(my)
                .min(self.height());
        (x0 < x1 && y0 < y1).then(|| Rect {
            x: x0,
            y: y0,
            width: x1 - x0,
            height: y1 - y0,
        })
    }

    fn fill_with_average(&mut self, block: Rect) {
        let mut sum = [0u64; 3];
        for y in block.y..block.y + block.height {
            for x in block.x..block.x + block.width {
                let p = self.image.get_pixel(x, y);
                for c in 0..3 {
                    sum[c] += u64::from(p[c]);
                }
            }
        }
        let n = u64::from(block.width) * u64::from(block.height);
        let avg = image::Rgb(sum.map(|s| (s / n) as u8));
        for y in block.y..block.y + block.height {
            for x in block.x..block.x + block.width {
                self.image.put_pixel(x, y, avg);
            }
        }
    }
}

/// Number of differing bits between two perceptual hashes; small means "looks the same".
pub fn hamming_distance(a: u64, b: u64) -> u32 {
    (a ^ b).count_ones()
}

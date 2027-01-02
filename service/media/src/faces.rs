//! Face detection port and its YuNet adapter (OpenCV Zoo, MIT licence, 230 KB ONNX model).
//! YuNet runs through `tract`, a pure-Rust ONNX runtime: no native library in the container.

use std::path::Path;
use std::sync::Arc;

use image::{GenericImageView, RgbImage, imageops};
use tract_onnx::prelude::*;

use crate::photo::Rect;

/// Port: anything that can point at faces in a picture.
pub trait FaceDetector: Send + Sync + 'static {
    /// An error means "could not look", never "no faces": the photo must then not be kept.
    fn detect(&self, image: &RgbImage) -> Result<Vec<Rect>, DetectError>;
}

#[derive(Debug, thiserror::Error)]
#[error("face detection failed: {0}")]
pub struct DetectError(pub String);

const SIZE: u32 = 640;
const STRIDES: [u32; 3] = [8, 16, 32];
/// Lower than OpenCV's 0.9 on purpose: missing a face is worse than blurring a fist.
const SCORE_THRESHOLD: f32 = 0.6;
/// For the closer and turned looks: they are many, so a cup or a door would be taken for a face too often.
const CLOSER_SCORE_THRESHOLD: f32 = 0.75;
const OVERLAP_THRESHOLD: f32 = 0.3;

/// The model misses faces narrower than about 10 of its pixels, and a photo from a phone is shrunk six times to fit it.
/// So parts of the photo are looked at too: squares of this side, which are not shrunk at all...
const PART_SIDE: u32 = SIZE;
/// ...or of this share of the longer side, so that the number of parts does not grow with the camera.
const PART_SHARE: f32 = 0.24;
/// How much neighbouring parts overlap: a face cut by one border is whole in the next part.
const PART_OVERLAP: f32 = 0.2;
/// A face that takes more of a part than this is seen in the whole photo as well, so here it is a mistake.
const PART_FACE_SHARE: f32 = 0.25;

type Runnable = Arc<TypedRunnableModel>;

pub struct YuNet {
    model: Runnable,
}

#[derive(Debug, thiserror::Error)]
#[error("cannot load the face model: {0}")]
pub struct LoadError(String);

impl YuNet {
    pub fn load(path: impl AsRef<Path>) -> Result<Self, LoadError> {
        let build = || -> TractResult<Runnable> {
            let size = SIZE as usize;
            let model = tract_onnx::onnx()
                .model_for_path(path)?
                .with_input_fact(0, f32::fact([1, 3, size, size]).into())?
                .into_optimized()?
                .into_runnable()?;
            Ok(model)
        };
        let model = build().map_err(|e| LoadError(e.to_string()))?;
        Ok(Self { model })
    }

    /// Looks at one picture of at most 640x640, placed in the top-left corner of the input.
    fn look(&self, small: &RgbImage, threshold: f32) -> Result<Vec<Candidate>, DetectError> {
        // YuNet wants BGR channel order and raw 0..255 values.
        let input = tract_ndarray::Array4::<f32>::from_shape_fn(
            (1, 3, SIZE as usize, SIZE as usize),
            |(_, c, y, x)| {
                small
                    .get_pixel_checked(x as u32, y as u32)
                    .map_or(0.0, |pixel| f32::from(pixel[2 - c]))
            },
        );
        let input: Tensor = input.into();
        let outputs = self
            .model
            .run(tvec!(input.into()))
            .map_err(|e| DetectError(e.to_string()))?;
        // Output order of the model: cls_8/16/32, obj_8/16/32, bbox_8/16/32, kps_8/16/32.
        let mut found = Vec::new();
        for (i, stride) in STRIDES.iter().enumerate() {
            let read = |n: usize| -> Result<Vec<f32>, DetectError> {
                let out = outputs
                    .get(n)
                    .ok_or_else(|| DetectError("missing output".into()))?;
                let view = out
                    .to_plain_array_view::<f32>()
                    .map_err(|e| DetectError(e.to_string()))?;
                Ok(view.iter().copied().collect())
            };
            let (cls, obj, bbox) = (read(i)?, read(3 + i)?, read(6 + i)?);
            let cols = SIZE / stride;
            for (cell, (c, o)) in cls.iter().zip(&obj).enumerate() {
                let score = (c.clamp(0.0, 1.0) * o.clamp(0.0, 1.0)).sqrt();
                if score < threshold {
                    continue;
                }
                let b = bbox
                    .get(cell * 4..cell * 4 + 4)
                    .ok_or_else(|| DetectError("unexpected box output".into()))?;
                let (row, col) = (cell as u32 / cols, cell as u32 % cols);
                let s = *stride as f32;
                let cx = (col as f32 + b[0]) * s;
                let cy = (row as f32 + b[1]) * s;
                let (bw, bh) = (b[2].exp() * s, b[3].exp() * s);
                found.push(Candidate {
                    score,
                    x0: cx - bw / 2.0,
                    y0: cy - bh / 2.0,
                    x1: cx + bw / 2.0,
                    y1: cy + bh / 2.0,
                });
            }
        }
        Ok(found)
    }

    /// Looks at one part of the picture four times, each time turned by a quarter: the model knows
    /// only faces that are more or less upright.
    fn look_around(
        &self,
        image: &RgbImage,
        part: Rect,
        upright: f32,
    ) -> Result<Vec<Candidate>, DetectError> {
        // Scaled to fit without stretching, so a model coordinate divided by `scale` is one of the part.
        let scale = SIZE as f32 / part.width.max(part.height) as f32;
        let fit = |side: u32| ((side as f32 * scale).round() as u32).clamp(1, SIZE);
        let view = image.view(part.x, part.y, part.width, part.height);
        let mut small = imageops::resize(
            &*view,
            fit(part.width),
            fit(part.height),
            imageops::FilterType::Triangle,
        );
        let mut found = Vec::new();
        for turn in 0..4 {
            let threshold = if turn == 0 {
                upright
            } else {
                CLOSER_SCORE_THRESHOLD
            };
            for mut face in self.look(&small, threshold)? {
                // Back by as many quarters as the picture was turned.
                let (mut width, mut height) = small.dimensions();
                for _ in 0..turn {
                    (width, height) = (height, width);
                    face = face.turned_back(height as f32);
                }
                found.push(face.placed(scale, part.x as f32, part.y as f32));
            }
            small = imageops::rotate90(&small);
        }
        Ok(found)
    }
}

impl FaceDetector for YuNet {
    fn detect(&self, image: &RgbImage) -> Result<Vec<Rect>, DetectError> {
        let (width, height) = image.dimensions();
        let whole = Rect {
            x: 0,
            y: 0,
            width,
            height,
        };
        let mut found = self.look_around(image, whole, SCORE_THRESHOLD)?;
        for part in parts(width, height) {
            let largest = part.width.max(part.height) as f32 * PART_FACE_SHARE;
            let faces = self.look_around(image, part, CLOSER_SCORE_THRESHOLD)?;
            found.extend(faces.into_iter().filter(|f| f.x1 - f.x0 <= largest));
        }
        Ok(suppress_overlaps(found)
            .into_iter()
            .filter_map(|c| c.to_rect(width, height))
            .collect())
    }
}

/// Overlapping squares that cover the picture; none when the picture itself is not larger than one.
fn parts(width: u32, height: u32) -> Vec<Rect> {
    let longer = width.max(height);
    let side = PART_SIDE.max((longer as f32 * PART_SHARE).round() as u32);
    if longer <= side {
        return Vec::new();
    }
    let starts = |length: u32| -> Vec<u32> {
        let Some(rest) = length.checked_sub(side).filter(|rest| *rest > 0) else {
            return vec![0];
        };
        let steps = (rest as f32 / (side as f32 * (1.0 - PART_OVERLAP))).ceil() as u32;
        (0..=steps)
            .map(|i| (u64::from(rest) * u64::from(i) / u64::from(steps)) as u32)
            .collect()
    };
    let columns = starts(width);
    starts(height)
        .into_iter()
        .flat_map(|y| {
            columns.iter().map(move |&x| Rect {
                x,
                y,
                width: side.min(width - x),
                height: side.min(height - y),
            })
        })
        .collect()
}

#[derive(Debug, Clone, Copy)]
struct Candidate {
    score: f32,
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
}

impl Candidate {
    /// The same face before the picture was turned clockwise by a quarter: a point (x, y) had
    /// become (`height` - y, x). `height` is the one before the turn.
    fn turned_back(self, height: f32) -> Self {
        Self {
            score: self.score,
            x0: self.y0,
            y0: height - self.x1,
            x1: self.y1,
            y1: height - self.x0,
        }
    }

    /// From the coordinates of a shrunk part to those of the picture.
    fn placed(self, scale: f32, x: f32, y: f32) -> Self {
        Self {
            score: self.score,
            x0: self.x0 / scale + x,
            y0: self.y0 / scale + y,
            x1: self.x1 / scale + x,
            y1: self.y1 / scale + y,
        }
    }

    fn area(&self) -> f32 {
        (self.x1 - self.x0).max(0.0) * (self.y1 - self.y0).max(0.0)
    }

    fn overlap(&self, other: &Self) -> f32 {
        let w = (self.x1.min(other.x1) - self.x0.max(other.x0)).max(0.0);
        let h = (self.y1.min(other.y1) - self.y0.max(other.y0)).max(0.0);
        let inter = w * h;
        inter / (self.area() + other.area() - inter)
    }

    fn to_rect(self, width: u32, height: u32) -> Option<Rect> {
        let x0 = self.x0.max(0.0).round() as u32;
        let y0 = self.y0.max(0.0).round() as u32;
        let x1 = (self.x1.round().max(0.0) as u32).min(width);
        let y1 = (self.y1.round().max(0.0) as u32).min(height);
        (x0 < x1 && y0 < y1).then(|| Rect {
            x: x0,
            y: y0,
            width: x1 - x0,
            height: y1 - y0,
        })
    }
}

/// Non-maximum suppression: neighbouring cells report the same face; keep the best of each group.
fn suppress_overlaps(mut candidates: Vec<Candidate>) -> Vec<Candidate> {
    candidates.sort_by(|a, b| b.score.total_cmp(&a.score));
    let mut kept: Vec<Candidate> = Vec::new();
    for c in candidates {
        if kept.iter().all(|k| k.overlap(&c) < OVERLAP_THRESHOLD) {
            kept.push(c);
        }
    }
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_the_model_sees_well_has_no_parts() {
        assert!(parts(640, 480).is_empty());
    }

    #[test]
    fn parts_overlap_and_reach_every_border() {
        for (width, height) in [(4000, 3000), (3000, 4000), (961, 20), (8660, 5773)] {
            let parts = parts(width, height);
            assert!(parts.len() <= 30, "{width}x{height}: {}", parts.len());
            for part in &parts {
                assert!(part.x + part.width <= width && part.y + part.height <= height);
            }
            let covered = |x: u32, y: u32| {
                parts.iter().any(|p| {
                    (p.x..p.x + p.width).contains(&x) && (p.y..p.y + p.height).contains(&y)
                })
            };
            for (x, y) in (0..=40).flat_map(|i| (0..=40).map(move |j| (i, j))) {
                let at = |i: u32, side: u32| (side - 1) * i / 40;
                assert!(covered(at(x, width), at(y, height)), "{width}x{height}");
            }
        }
    }
}

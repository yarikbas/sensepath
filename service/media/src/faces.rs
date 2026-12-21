//! Face detection port and its YuNet adapter (OpenCV Zoo, MIT licence, 230 KB ONNX model).
//! YuNet runs through `tract`, a pure-Rust ONNX runtime: no native library in the container.

use std::path::Path;
use std::sync::Arc;

use image::{RgbImage, imageops};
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
const OVERLAP_THRESHOLD: f32 = 0.3;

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

    /// The picture is scaled to fit 640x640 without stretching and placed in the top-left
    /// corner, so a model coordinate divided by `scale` is a picture coordinate.
    fn prepare(image: &RgbImage) -> (Tensor, f32) {
        let scale = SIZE as f32 / image.width().max(image.height()) as f32;
        let w = ((image.width() as f32 * scale).round() as u32).clamp(1, SIZE);
        let h = ((image.height() as f32 * scale).round() as u32).clamp(1, SIZE);
        let small = imageops::resize(image, w, h, imageops::FilterType::Triangle);
        // YuNet wants BGR channel order and raw 0..255 values.
        let input = tract_ndarray::Array4::<f32>::from_shape_fn(
            (1, 3, SIZE as usize, SIZE as usize),
            |(_, c, y, x)| {
                let (x, y) = (x as u32, y as u32);
                if x < w && y < h {
                    small.get_pixel(x, y)[2 - c] as f32
                } else {
                    0.0
                }
            },
        );
        (input.into(), scale)
    }
}

impl FaceDetector for YuNet {
    fn detect(&self, image: &RgbImage) -> Result<Vec<Rect>, DetectError> {
        let (input, scale) = Self::prepare(image);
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
                if score < SCORE_THRESHOLD {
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
                    x0: (cx - bw / 2.0) / scale,
                    y0: (cy - bh / 2.0) / scale,
                    x1: (cx + bw / 2.0) / scale,
                    y1: (cy + bh / 2.0) / scale,
                });
            }
        }
        Ok(suppress_overlaps(found)
            .into_iter()
            .filter_map(|c| c.to_rect(image.width(), image.height()))
            .collect())
    }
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

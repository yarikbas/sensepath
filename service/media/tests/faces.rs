//! Face detection with the real YuNet model on real pictures.

use image::{RgbImage, imageops};
use sensepath_media::faces::{FaceDetector, YuNet};
use sensepath_media::photo::Rect;

fn model() -> YuNet {
    YuNet::load(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/models/face_detection_yunet_2023mar.onnx"
    ))
    .unwrap()
}

fn astronaut() -> RgbImage {
    image::open(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/astronaut.jpg"
    ))
    .unwrap()
    .into_rgb8()
}

fn overlaps(found: &Rect, expected: &Rect) -> f32 {
    let x0 = found.x.max(expected.x);
    let y0 = found.y.max(expected.y);
    let x1 = (found.x + found.width).min(expected.x + expected.width);
    let y1 = (found.y + found.height).min(expected.y + expected.height);
    let inter = x1.saturating_sub(x0) as f32 * y1.saturating_sub(y0) as f32;
    let union = (found.width * found.height + expected.width * expected.height) as f32 - inter;
    inter / union
}

// Where the face is in the 512x512 portrait (checked by eye and with the reference runtime).
const FACE: Rect = Rect {
    x: 178,
    y: 62,
    width: 91,
    height: 112,
};

#[test]
fn finds_the_one_face_in_a_portrait() {
    let faces = model().detect(&astronaut()).unwrap();
    assert_eq!(faces.len(), 1, "{faces:?}");
    assert!(overlaps(&faces[0], &FACE) > 0.7, "{faces:?}");
}

#[test]
fn finds_the_face_in_a_wide_picture_too() {
    // Same portrait on a wide grey canvas, so the picture is not square.
    let mut wide = RgbImage::from_pixel(1200, 600, image::Rgb([128, 128, 128]));
    imageops::overlay(&mut wide, &astronaut(), 600, 40);
    let faces = model().detect(&wide).unwrap();
    assert_eq!(faces.len(), 1, "{faces:?}");
    let moved = Rect {
        x: FACE.x + 600,
        y: FACE.y + 40,
        ..FACE
    };
    assert!(overlaps(&faces[0], &moved) > 0.6, "{faces:?}");
}

#[test]
fn finds_nothing_in_a_picture_without_people() {
    let wall = RgbImage::from_fn(640, 480, |x, y| {
        image::Rgb([(x % 256) as u8, (y % 256) as u8, 90])
    });
    assert!(model().detect(&wall).unwrap().is_empty());
}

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

/// A grey picture with the portrait, `side` pixels wide, at (`x`, `y`).
fn portrait_on(canvas: (u32, u32), portrait: &RgbImage, side: u32, x: i64, y: i64) -> RgbImage {
    let mut picture = RgbImage::from_pixel(canvas.0, canvas.1, image::Rgb([225, 228, 230]));
    let small = imageops::resize(portrait, side, side, imageops::FilterType::Lanczos3);
    imageops::overlay(&mut picture, &small, x, y);
    picture
}

fn covers(faces: &[Rect], x: u32, y: u32) -> bool {
    faces.iter().any(|f| {
        (f.x..f.x + f.width).contains(&x)
            && (f.y..f.y + f.height).contains(&y)
            && f.width < 300
            && f.height < 300
    })
}

#[test]
fn finds_a_face_that_lies_on_its_side_or_is_upside_down() {
    let portrait = astronaut();
    let (cx, cy) = (FACE.x + FACE.width / 2, FACE.y + FACE.height / 2);
    let turned = [
        ("right", imageops::rotate90(&portrait), (511 - cy, cx)),
        ("over", imageops::rotate180(&portrait), (511 - cx, 511 - cy)),
        ("left", imageops::rotate270(&portrait), (cy, 511 - cx)),
    ];
    let side = 440;
    for (way, portrait, (x, y)) in turned {
        let picture = portrait_on((1600, 1200), &portrait, side, 600, 300);
        let (x, y) = (600 + x * side / 512, 300 + y * side / 512);
        let faces = model().detect(&picture).unwrap();
        assert!(covers(&faces, x, y), "{way}: {faces:?}");
    }
}

#[test]
fn finds_a_small_face_in_a_picture_from_a_phone() {
    // The face is about 28 pixels wide: a person at the other end of a room.
    let side = 160;
    let picture = portrait_on((4000, 3000), &astronaut(), side, 2100, 900);
    let at = |v: u32| v * side / 512;
    let faces = model().detect(&picture).unwrap();
    let (x, y) = (
        2100 + at(FACE.x + FACE.width / 2),
        900 + at(FACE.y + FACE.height / 2),
    );
    assert!(covers(&faces, x, y), "{faces:?}");
}

#[test]
fn finds_a_face_at_the_edge_of_a_picture_from_a_phone() {
    let side = 300;
    let picture = portrait_on((3000, 4000), &astronaut(), side, 2700, 3700);
    let at = |v: u32| v * side / 512;
    let faces = model().detect(&picture).unwrap();
    let (x, y) = (
        2700 + at(FACE.x + FACE.width / 2),
        3700 + at(FACE.y + FACE.height / 2),
    );
    assert!(covers(&faces, x, y), "{faces:?}");
}

#[test]
fn finds_a_tiny_face_in_a_small_picture() {
    let side = 64;
    let picture = portrait_on((1200, 900), &astronaut(), side, 1010, 90);
    let at = |v: u32| v * side / 512;
    let faces = model().detect(&picture).unwrap();
    let (x, y) = (
        1010 + at(FACE.x + FACE.width / 2),
        90 + at(FACE.y + FACE.height / 2),
    );
    assert!(covers(&faces, x, y), "{faces:?}");
}

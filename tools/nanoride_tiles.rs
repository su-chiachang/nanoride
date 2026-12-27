//! Bakes the turf and mud tiles with MapSynth. Copy into MapSynth's examples/, then see README.md.
//! NAME_diff.png is sRGB colour; NAME_nh.png holds the normal's world x and z in red and green, height in blue.
use mapsynth::earth::{Earth, Here, look};
use mapsynth::field::par_rows;
use mapsynth::material::to_srgb;

const N: usize = 1024;
const WIDE: f32 = 2.4;
const EDGE: f32 = 0.18; // share of the tile that cross-fades into its neighbour so it repeats without a seam

fn main() {
    let out = std::env::args().nth(1).expect("nanoride_tiles OUT_DIR");
    for (name, soil, here) in [
        ("turf", Earth::Forest, Here { cover: 1.0, sat: 0.3, ..Here::default() }),
        ("mud", Earth::Loam, Here { sat: 0.8, wear: 0.15, deep: 0.03, loose: 14.0, ..Here::default() }),
    ] {
        let at = |x: f32, z: f32| {
            let l = look(soil, &Here { p: [x + 7.0, 0.0, z + 3.0], px: WIDE / N as f32, ..here });
            [l.albedo[0], l.albedo[1], l.albedo[2], l.normal[0], l.normal[2], l.height]
        };
        let mut px = vec![[0.0f32; 6]; N * N];
        par_rows(&mut px, N, |y, row| {
            for (x, o) in row.iter_mut().enumerate() {
                let (u, v) = (x as f32 / N as f32, y as f32 / N as f32);
                let fade = |t: f32| { let k = (t / EDGE).min(1.0); k * k * (3.0 - 2.0 * k) };
                let (a, b) = (fade(u), fade(v));
                for (w, du, dv) in [(a * b, 0.0, 0.0), ((1.0 - a) * b, 1.0, 0.0), (a * (1.0 - b), 0.0, 1.0), ((1.0 - a) * (1.0 - b), 1.0, 1.0)] {
                    if w > 0.0 {
                        let s = at((u + du) * WIDE, (v + dv) * WIDE);
                        for k in 0..6 { o[k] += w * s[k]; }
                    }
                }
            }
        });
        let mut h: Vec<f32> = px.iter().map(|p| p[5]).collect();
        h.sort_by(f32::total_cmp);
        let (lo, hi) = (h[h.len() / 50], h[h.len() * 49 / 50]);
        let byte = |v: f32| (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
        let save = |kind: &str, f: &dyn Fn(&[f32; 6]) -> [u8; 3]| {
            image::RgbImage::from_fn(N as u32, N as u32, |x, y| image::Rgb(f(&px[y as usize * N + x as usize]))).save(format!("{out}/{name}_{kind}.png")).expect("save");
        };
        save("diff", &|p| [0, 1, 2].map(|k| byte(to_srgb(p[k]))));
        save("nh", &|p| [byte(p[3] * 0.5 + 0.5), byte(p[4] * 0.5 + 0.5), byte((p[5] - lo) / (hi - lo).max(1e-6))]);
        println!("{name}: height {lo:.4} to {hi:.4} m");
    }
}

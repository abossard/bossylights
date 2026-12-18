//! The PNG file of a matrix, read back with an independent decoder.
use matrix_preview::{Cell, Channels, MatrixPreview};

fn decoded(file: &[u8]) -> (usize, usize, Vec<u8>) {
    let mut reader = png::Decoder::new(std::io::Cursor::new(file))
        .read_info()
        .expect("a PNG header");
    let mut pixels = vec![0; reader.output_buffer_size().expect("a size")];
    let info = reader.next_frame(&mut pixels).expect("a PNG frame");
    pixels.truncate(info.buffer_size());
    (info.width as usize, info.height as usize, pixels)
}

fn filled(columns: u16, rows: u16, channels: Channels) -> MatrixPreview {
    let mut matrix = MatrixPreview::new(columns, rows, channels);
    for (at, cell) in matrix.cells_mut().iter_mut().enumerate() {
        *cell = Cell::rgb((at * 7) as u8, (at * 13 + 40) as u8, (at / 3 + 90) as u8);
    }
    matrix
}

#[test]
fn a_decoder_reads_each_cell_and_the_white_grid_of_an_rgbw_matrix() {
    for channels in [Channels::Rgb, Channels::Rgbw] {
        for (columns, rows, scale) in [
            (1u16, 1u16, 1usize),
            (3, 2, 1),
            (16, 16, 8),
            (60, 1, 4),
            (300, 80, 3),
        ] {
            let matrix = filled(columns, rows, channels);
            let (width, height, pixels) = decoded(&matrix.png(scale as u16));
            let grids = if channels == Channels::Rgbw {
                usize::from(columns) * 2 + 1
            } else {
                usize::from(columns)
            };
            assert_eq!((width, height), (grids * scale, usize::from(rows) * scale));
            for y in 0..height {
                for x in 0..width {
                    let (column, row) = (x / scale, (y / scale) as u16);
                    let got = &pixels[(y * width + x) * 3..][..3];
                    let want = if column < usize::from(columns) {
                        let cell = matrix.at(column as u16, row);
                        [cell.r, cell.g, cell.b]
                    } else if column == usize::from(columns) {
                        [0; 3]
                    } else {
                        [matrix
                            .at((column - usize::from(columns) - 1) as u16, row)
                            .white(); 3]
                    };
                    assert_eq!(
                        got, want,
                        "pixel {x}, {y} of {columns} by {rows} at scale {scale}, {channels:?}"
                    );
                }
            }
        }
    }
}

#[test]
fn white_is_the_smallest_of_red_green_and_blue() {
    for (r, g, b, white) in [
        (0, 0, 0, 0),
        (255, 255, 255, 255),
        (200, 100, 50, 50),
        (10, 250, 10, 10),
        (7, 7, 200, 7),
        (90, 30, 60, 30),
    ] {
        assert_eq!(Cell::rgb(r, g, b).white(), white, "{r}, {g}, {b}");
    }
}

#[test]
fn a_cell_outside_the_matrix_is_black() {
    let matrix = MatrixPreview::new(2, 2, Channels::Rgb);
    assert_eq!(matrix.at(2, 0), Cell::default());
    assert_eq!(matrix.at(0, 2), Cell::default());
}

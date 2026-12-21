use engine_core::{Color, OutputKind};

/// Change the pixel format at the same receiver address.
pub fn with_color(kind: OutputKind, color: Color) -> OutputKind {
    let OutputKind::Ddp { address, .. } = kind else {
        unreachable!()
    };
    OutputKind::Ddp { address, color }
}

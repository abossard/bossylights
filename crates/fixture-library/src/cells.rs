//! Cells that all start one channel off (#395, rule R2), as in Eurolite LED IP PIX Strobe
//! Frost "33 Channel": every RGB cell starts on Green, the last ends on Frost, Red 1 is in
//! no cell. A cell that is only unlike its neighbours (a strobe beside pars) is a real
//! fixture shape and is no shift.

use crate::model::{Byte, Function, Mode};
use alloc::vec::Vec;

/// What a channel is, for comparing cells.
type Role = (Function, Byte);

/// How far every cell of one size is off, when they are: moved by `by` channels they all
/// do the same, no channel leaves the mode and none lands in a cell of another size.
/// Only sizes where at least two cells already do the same and one does not are tried.
pub(crate) fn shifted(mode: &Mode) -> Option<i8> {
    let roles_at = |n: i32| -> Option<Role> {
        let channel = mode.channels.get(usize::try_from(n).ok()?)?;
        Some((channel.role(), channel.byte))
    };
    let roles = |cell: &[i32]| -> Option<Vec<Role>> { cell.iter().map(|&n| roles_at(n)).collect() };
    let mut sizes: Vec<usize> = mode.pixels.iter().map(Vec::len).collect();
    sizes.sort_unstable();
    sizes.dedup();
    sizes.into_iter().find_map(|size| {
        let (group, others): (Vec<&Vec<u16>>, Vec<&Vec<u16>>) =
            mode.pixels.iter().partition(|cell| cell.len() == size);
        let cells: Vec<Vec<i32>> = group
            .iter()
            .map(|cell| cell.iter().map(|&n| i32::from(n)).collect())
            .collect();
        let now: Vec<Vec<Role>> = cells
            .iter()
            .map(|cell| roles(cell))
            .collect::<Option<_>>()?;
        if !mixed(&now) {
            return None;
        }
        let taken: Vec<i32> = others
            .iter()
            .flat_map(|cell| cell.iter().map(|&n| i32::from(n)))
            .collect();
        [-1i8, 1].into_iter().find(|&by| {
            let moved: Option<Vec<Vec<Role>>> = cells
                .iter()
                .map(|cell| {
                    let cell: Vec<i32> = cell.iter().map(|n| n + i32::from(by)).collect();
                    if cell.iter().any(|n| taken.contains(n)) {
                        return None;
                    }
                    roles(&cell)
                })
                .collect();
            moved.is_some_and(|moved| all_alike(&moved))
        })
    })
}

/// At least two cells do the same, and at least one does not.
fn mixed(cells: &[Vec<Role>]) -> bool {
    let some_pair = cells
        .iter()
        .enumerate()
        .any(|(i, a)| cells.iter().skip(i + 1).any(|b| alike(a, b)));
    some_pair && !all_alike(cells)
}

fn all_alike(cells: &[Vec<Role>]) -> bool {
    cells.windows(2).all(|pair| match pair {
        [a, b] => alike(a, b),
        _ => true,
    })
}

/// The same roles, in any order: each role of `a` takes one equal role of `b`, none is left.
fn alike(a: &[Role], b: &[Role]) -> bool {
    let mut left = b.to_vec();
    a.iter().all(|role| {
        left.iter()
            .position(|other| other == role)
            .map(|at| left.swap_remove(at))
            .is_some()
    }) && left.is_empty()
}

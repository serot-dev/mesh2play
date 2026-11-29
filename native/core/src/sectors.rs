// Mesh2Play — developed by Serot.Dev — MIT License
//! Sector grid with sticky ownership, the same as `SectorGrid` in `@mesh2play/world`.

/// A world split into square sectors of `sector_size` tiles.
#[derive(Clone, Copy, Debug)]
pub struct SectorGrid {
    pub width: f64,
    pub height: f64,
    pub sector_size: f64,
    pub cols: i64,
    pub rows: i64,
}

impl SectorGrid {
    pub fn new(width: f64, height: f64, sector_size: f64) -> Self {
        Self::try_new(width, height, sector_size).expect("SectorGrid: width, height and sector size must be finite and > 0")
    }

    /// `None` unless the sizes are finite and > 0 and the grid has at most 2^53 sectors: a zero
    /// width used to panic in `sector_of` (and abort a game calling through the C API).
    pub fn try_new(width: f64, height: f64, sector_size: f64) -> Option<Self> {
        if ![width, height, sector_size].iter().all(|v| v.is_finite() && *v > 0.0) {
            return None;
        }
        let (cols, rows) = ((width / sector_size).ceil(), (height / sector_size).ceil());
        if cols * rows > 9_007_199_254_740_992.0 {
            return None;
        }
        Some(Self { width, height, sector_size, cols: cols as i64, rows: rows as i64 })
    }

    pub fn count(&self) -> i64 {
        self.cols * self.rows
    }

    /// Sector containing (x, y), clamped to the map.
    pub fn sector_of(&self, x: f64, y: f64) -> i64 {
        let cx = ((x / self.sector_size).floor() as i64).clamp(0, self.cols - 1);
        let cy = ((y / self.sector_size).floor() as i64).clamp(0, self.rows - 1);
        cy * self.cols + cx
    }

    /// Tile rectangle `(x, y, w, h)` of a sector.
    pub fn bounds(&self, sector: i64) -> (f64, f64, f64, f64) {
        let (cx, cy) = (sector % self.cols, sector / self.cols);
        let (x, y) = (cx as f64 * self.sector_size, cy as f64 * self.sector_size);
        (x, y, self.sector_size.min(self.width - x), self.sector_size.min(self.height - y))
    }

    /// Owner with hysteresis: the current owner keeps the entity while it is
    /// within `margin` tiles past its border (pass `current = -1` for none).
    pub fn owner_of(&self, current: i64, x: f64, y: f64, margin: f64) -> i64 {
        if current >= 0 && current < self.count() {
            let (bx, by, bw, bh) = self.bounds(current);
            if x >= bx - margin && x < bx + bw + margin && y >= by - margin && y < by + bh + margin {
                return current;
            }
        }
        self.sector_of(x, y)
    }
}

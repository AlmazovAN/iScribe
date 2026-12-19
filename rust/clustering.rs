// Speaker clustering compatible with @yourdevice/engine 0.1.1.
// No audio, threading, external dependencies or model code.
fn cosine(a: &[f64], b: &[f64]) -> f64 {
    let (mut dot, mut na, mut nb) = (0.0, 0.0, 0.0);
    for (&x, &y) in a.iter().zip(b) {
        dot += x * y;
        na += x * x;
        nb += y * y;
    }
    let denom = na.sqrt() * nb.sqrt();
    if denom == 0.0 { 1.0 } else { 1.0 - dot / denom }
}

fn cluster(data: &[f64], n: usize, dim: usize, threshold: f64, cap: usize) -> Vec<usize> {
    let m = n.min(cap);
    let sample: Vec<_> = (0..m).map(|k| {
        let i = k * n / m;
        &data[i * dim..(i + 1) * dim]
    }).collect();
    let mut dist = vec![0.0; m * m];
    let mut max = 0.0_f64;
    for i in 0..m {
        for j in i + 1..m {
            let d = cosine(sample[i], sample[j]);
            max = max.max(d);
            dist[i * m + j] = d;
            dist[j * m + i] = d;
        }
    }
    // Same strict collapse guard as the JS engine.
    if m >= 2 && max < threshold { return vec![0; n]; }
    let mut members: Vec<Vec<usize>> = (0..m).map(|i| vec![i]).collect();
    let mut active: Vec<usize> = (0..m).collect();
    // Memoize unchanged pairs, recompute in original member order on merge.
    let mut memo = vec![f64::NAN; m * m];
    while active.len() > 1 {
        let (mut best, mut bi, mut bj) = (f64::INFINITY, 0, 0);
        for (i, &a) in active.iter().enumerate() {
            for (j, &b) in active.iter().enumerate().skip(i + 1) {
                let key = a * m + b;
                let mut d = memo[key];
                if d.is_nan() {
                    let mut sum = 0.0;
                    for &x in &members[a] {
                        for &y in &members[b] { sum += dist[x * m + y]; }
                    }
                    d = sum / (members[a].len() * members[b].len()) as f64;
                    memo[key] = d;
                }
                if d < best { best = d; bi = i; bj = j; }
            }
        }
        if best > threshold { break; }
        let a = active[bi];
        let b = active.remove(bj);
        let tail = std::mem::take(&mut members[b]);
        members[a].extend(tail);
        for k in 0..m {
            memo[a * m + k] = f64::NAN;
            memo[k * m + a] = f64::NAN;
        }
    }
    // Active slots stay ordered by lowest member index.
    let mut labels = vec![0; m];
    for (label, &a) in active.iter().enumerate() {
        for &idx in &members[a] { labels[idx] = label; }
    }
    if n <= cap { return labels; }
    let count = active.len();
    let mut centroids = vec![0.0; count * dim];
    let mut sizes = vec![0; count];
    // JS centroidOf uses Float32Array and rounds on EVERY addition/division.
    for (k, &label) in labels.iter().enumerate() {
        sizes[label] += 1;
        for i in 0..dim {
            let p = label * dim + i;
            centroids[p] = (centroids[p] + sample[k][i]) as f32 as f64;
        }
    }
    for c in 0..count {
        for i in 0..dim {
            let p = c * dim + i;
            centroids[p] = (centroids[p] / sizes[c] as f64) as f32 as f64;
        }
    }
    data.chunks_exact(dim).map(|e| {
        let (mut best, mut best_dist) = (0, f64::INFINITY);
        for c in 0..count {
            let d = cosine(e, &centroids[c * dim..(c + 1) * dim]);
            if d < best_dist { best_dist = d; best = c; }
        }
        best
    }).collect()
}

// The host allocates a contiguous f64 input, then cluster_in_place replaces
// its first n elements with labels. Only the allocating host uses these ABI
// functions; the JS adapter validates lengths, dimensions and finite values.
#[no_mangle]
pub extern "C" fn allocate(len: usize) -> *mut f64 {
    Box::into_raw(vec![0.0; len].into_boxed_slice()) as *mut f64
}

#[no_mangle]
pub unsafe extern "C" fn release(ptr: *mut f64, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
}

#[no_mangle]
pub unsafe extern "C" fn cluster_in_place(ptr: *mut f64, n: usize, dim: usize, threshold: f64, cap: usize) -> i32 {
    if n == 0 || dim == 0 || cap == 0 || cap > 400 || n > 20_000 || dim > 2048 || !threshold.is_finite() {
        return 0;
    }
    let Some(len) = n.checked_mul(dim) else { return 0; };
    let data = std::slice::from_raw_parts_mut(ptr, len);
    if data.iter().any(|x| !x.is_finite()) { return 0; }
    let labels = cluster(data, n, dim, threshold, cap);
    for (i, label) in labels.into_iter().enumerate() { data[i] = label as f64; }
    1
}

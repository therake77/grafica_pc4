# Tratamiento de imagen y robustez de detección MindAR

## Benchmark: Baseline (640×480, `.mind` original 1 target, sin filtro)

Medido con `tools/bench/detection.html?res=640x480` (N = 10 semillas por caso, jitter ±40 px y ±10°):

| Caso | Hits | Avg Features | Avg Match (ms) | Extra |
|---|---:|---:|---:|---|
| `control_180px` | 10/10 | 131 | 14.66 | |
| `far_100px` | 10/10 | 64 | 5.19 | |
| `far_90px` | 8/10 | 56 | 2.37 | |
| `near_1400px` | 10/10 | 62 | 4.24 | 5.0/9 crops |
| `low_light` | 0/10 | 15 | 0.70 | |
| `bright_global` | 10/10 | 123 | 10.71 | |
| `glare_local` | 0/10 | 103 | 2.96 | |
| `occluded_50` | 10/10 | 87 | 6.32 | |
| `occluded_70` | 0/10 | 36 | 1.38 | |
| `blur_2px` | 10/10 | 88 | 7.42 | |

- `filterAvgMs`: 0 ms
- `matchAvgMs` global: 3.00 ms

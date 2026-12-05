Page-corner models used by the native page finder (modules/live-page-detector, loaded by
utils/pageModels.ts and run with ONNX Runtime, MIT).

doc-corners.onnx - DocAligner heatmap model (lcnet100_h_e_bifpn_256_fp32.onnx), 4.8 MB.
  Precise (within ~0.5% of the frame): runs a few times a second on its own thread.
  SHA-256: F4117B786E3A18470F3865C93F3C2BD69D9B998EDD60F385574A5C665E79594E

doc-corners-fast.onnx - DocAligner point model (lcnet050_p_multi_decoder_l3_d64_256_fp32.onnx), 4.9 MB.
  Fast (~40 ms on a Nokia C31): runs on nearly every camera frame.
  SHA-256: 32D186080CE16442674D4C0EAAAAAC878EEA289B56A8D1284F05FFF1FF42E220

Source: https://github.com/DocsaidLab/DocAligner (model zoo; PyPI package docaligner-docsaid 1.1.1)
License: Apache License 2.0, Copyright DocsaidLab. Free for commercial use; keep this notice.
Input for both: 256 x 256, planar BGR, float 0..1 (built natively from the camera's YUV or the photo's RGBA).

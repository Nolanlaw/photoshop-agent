/**
 * Local Windows CPU ONNX hair/alpha matting fallback model catalog.
 *
 * Only file byte counts and SHA-256 digests directly verified from upstream
 * Hugging Face LFS metadata are populated; unavailable digests remain null.
 */

export const MATTING_MODEL_CATALOG = Object.freeze([
  {
    id: 'birefnet-lite-onnx-fp32',
    repo: 'onnx-community/BiRefNet_lite-ONNX',
    upstreamRepo: 'ZhengPeng7/BiRefNet_lite',
    license: 'MIT',
    commercialAllowed: true,
    licenseCaution: null,
    recommended: true,
    role: 'Primary Windows CPU ONNX fine-hair matte generator',
    artifactPath: 'onnx/model.onnx',
    sizeBytes: 222499721,
    sizeDisplay: '222,499,721 B (~212.2 MiB)',
    sha256: '64d1639bf303f8d8e6e4661ceb22d9bbf86d62209fd44ffbd765d6b5e55e37bb',
    hfCommit: 'd5eb86b285050571524bfd6fc5e1eaca00e90e27',
    hfBlobUrl:
      'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/blob/d5eb86b285050571524bfd6fc5e1eaca00e90e27/onnx/model.onnx',
    deploymentWindowsCpu:
      'Python onnxruntime (CPUExecutionProvider) or Node onnxruntime-node; ImageNet RGB float32 NCHW normalization, sigmoid alpha output exported as 8-bit grayscale or RGBA PNG.',
    trimapRequired: false,
    strengths:
      'High strand fidelity at tractable CPU memory footprint; permissive MIT license.',
    limitations:
      'Slower per-frame on CPU than MODNet; best paired with full-resolution ROI or tiled inference and Photoshop soft-matte cleanup.',
  },
  {
    id: 'birefnet-lite-onnx-fp16',
    repo: 'onnx-community/BiRefNet_lite-ONNX',
    upstreamRepo: 'ZhengPeng7/BiRefNet_lite',
    license: 'MIT',
    commercialAllowed: true,
    licenseCaution: null,
    recommended: false,
    role: 'Half-precision BiRefNet_lite variant (smaller download)',
    artifactPath: 'onnx/model_fp16.onnx',
    sizeBytes: 114538221,
    sizeDisplay: '114,538,221 B (~109.2 MiB)',
    sha256: 'd39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402',
    hfCommit: 'db9ccf99bf7ea4ed8d4591c3665f081671a54e2e',
    hfBlobUrl:
      'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/blob/db9ccf99bf7ea4ed8d4591c3665f081671a54e2e/onnx/model_fp16.onnx',
    deploymentWindowsCpu:
      'onnxruntime (CPUExecutionProvider); note pure x86 CPU execution often upcasts or falls back for fp16 kernels, so prefer fp32 when disk allows.',
    trimapRequired: false,
    strengths: 'Halves download size relative to fp32 while retaining MIT license.',
    limitations:
      'On Windows CPU-only ORT without FP16 SIMD acceleration, latency may match or trail fp32.',
  },
  {
    id: 'birefnet-512x512-onnx-fp32',
    repo: 'onnx-community/BiRefNet_512x512-ONNX',
    upstreamRepo: 'ZhengPeng7/BiRefNet',
    license: 'MIT',
    commercialAllowed: true,
    licenseCaution: null,
    recommended: false,
    role: 'Full BiRefNet 512x512 heavy baseline',
    artifactPath: 'onnx/model.onnx',
    sizeBytes: 940413603,
    sizeDisplay: '940,413,603 B (~896.8 MiB)',
    sha256: '617a11ca04cb13a2817bfad605969b4a9a040fceedbaaa46348a3957f0f6c254',
    hfCommit: 'aa6c011ae84c6dbba86760b1773663216f1f15ea',
    hfBlobUrl:
      'https://huggingface.co/onnx-community/BiRefNet_512x512-ONNX/blob/aa6c011ae84c6dbba86760b1773663216f1f15ea/onnx/model.onnx',
    deploymentWindowsCpu:
      'onnxruntime (CPUExecutionProvider) with fixed 512x512 resize input.',
    trimapRequired: false,
    strengths: 'Strong global structure discrimination under MIT license.',
    limitations:
      '~940 MB footprint and fixed 512x512 input blurs ultra-fine 4K flyaway strands unless tiled.',
  },
  {
    id: 'vitmatte-small-composition-1k',
    repo: 'Xenova/vitmatte-small-composition-1k',
    upstreamRepo: 'hustvl/ViTMatte',
    license: 'MIT',
    commercialAllowed: true,
    licenseCaution: null,
    recommended: false,
    role: 'Trimap-guided alpha refinement specialist',
    artifactPath: 'onnx/model.onnx (also model_quantized.onnx)',
    sizeBytes: null,
    sizeDisplay: '104 MB fp32 / 27.5 MB quantized (exact byte count unverified offline)',
    sha256: null,
    hfCommit: null,
    hfBlobUrl: 'https://huggingface.co/Xenova/vitmatte-small-composition-1k',
    deploymentWindowsCpu:
      'onnxruntime or @huggingface/transformers; takes 4-channel concatenated RGB + generated trimap derived from Photoshop initial mask morphology.',
    trimapRequired: true,
    strengths:
      'Dedicated alpha-matting objective preserves semi-transparent hair strands cleanly inside unknown trimap bands.',
    limitations:
      'Requires an explicit trimap pre-pass (erode/dilate of coarse Select Subject mask); exact LFS sha256 not verified in retrieved metadata.',
  },
  {
    id: 'xenova-modnet',
    repo: 'Xenova/modnet',
    upstreamRepo: 'ZHKKKe/MODNet',
    license: 'Apache-2.0 (HF card) / CC-BY-NC-SA-4.0 (upstream repo)',
    commercialAllowed: false,
    licenseCaution:
      'Hugging Face repo metadata lists Apache-2.0, while upstream ZHKKKe/MODNet specifies CC-BY-NC-SA-4.0 (non-commercial, share-alike). Treat as non-commercial unless upstream permission is verified.',
    recommended: false,
    role: 'Fast lightweight portrait-only matte fallback',
    artifactPath: 'onnx/model.onnx',
    sizeBytes: 25888640,
    sizeDisplay: '25,888,640 B (~24.7 MiB)',
    sha256: '07c308cf0fc7e8e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9',
    hfCommit: 'e231692d2977d62c7be22830f92d9f8a2f0737f7',
    hfBlobUrl:
      'https://huggingface.co/Xenova/modnet/blob/e231692d2977d62c7be22830f92d9f8a2f0737f7/onnx/model.onnx',
    deploymentWindowsCpu:
      'Fastest CPU ONNX execution (~25.9 MB); 512x512 RGB input normalized to [-1, 1].',
    trimapRequired: false,
    strengths: 'Minimal CPU RAM and latency for human portraits.',
    limitations:
      'Portrait domain only; non-commercial upstream license conflict (CC-BY-NC-SA-4.0).',
  },
  {
    id: 'briaai-rmbg-1.4',
    repo: 'briaai/RMBG-1.4',
    upstreamRepo: 'briaai/RMBG-1.4',
    license: 'CC-BY-NC-4.0 (custom non-commercial research/eval)',
    commercialAllowed: false,
    licenseCaution: 'Non-commercial license (BRIA RMBG-1.4); commercial license sold separately.',
    recommended: false,
    role: 'Non-commercial general foreground segmentation comparison',
    artifactPath: 'onnx/model.onnx',
    sizeBytes: 176153355,
    sizeDisplay: '176,153,355 B (~168.0 MiB)',
    sha256: '8cafcf770b06757c4eaced21b1a88e57fd2b66de01b8045f35f01535ba742e0f',
    hfCommit: '36193ca99011a46a75e1862696b5a5a30ca25527',
    hfBlobUrl:
      'https://huggingface.co/briaai/RMBG-1.4/blob/36193ca99011a46a75e1862696b5a5a30ca25527/onnx/model.onnx',
    deploymentWindowsCpu: 'onnxruntime CPUExecutionProvider (1024x1024 normalized RGB).',
    trimapRequired: false,
    strengths: 'Crisp general edges without trimap.',
    limitations: 'Non-commercial license; commercial use prohibited without BRIA agreement.',
  },
  {
    id: 'briaai-rmbg-2.0',
    repo: 'briaai/RMBG-2.0',
    upstreamRepo: 'briaai/RMBG-2.0',
    license: 'CC-BY-NC-4.0',
    commercialAllowed: false,
    licenseCaution: 'Non-commercial license (CC-BY-NC-4.0); BiRefNet-derived weights.',
    recommended: false,
    role: 'Non-commercial high-accuracy comparison baseline',
    artifactPath: 'onnx/model.onnx',
    sizeBytes: null,
    sizeDisplay: '~0.2B parameters (exact ONNX byte count / sha256 unverified offline)',
    sha256: null,
    hfCommit: null,
    hfBlobUrl: 'https://huggingface.co/briaai/RMBG-2.0',
    deploymentWindowsCpu: 'onnxruntime CPUExecutionProvider (1024x1024 ImageNet normalization).',
    trimapRequired: false,
    strengths: 'Strong fine-hair separation on high-contrast backgrounds.',
    limitations:
      'Non-commercial CC-BY-NC-4.0 license; exact ONNX LFS sha256 not verified in retrieved metadata.',
  },
]);

export function getMattingModelCatalog() {
  return MATTING_MODEL_CATALOG;
}

export function getRecommendedMattingModel() {
  return MATTING_MODEL_CATALOG.find((entry) => entry.recommended) || MATTING_MODEL_CATALOG[0];
}

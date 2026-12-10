import { defineCategory } from '../defineCategory';
import { all, dirNamed, ext, hasChild, isDir, isFile, largerThan, nameMatches } from '../match';

const MB = 1024 * 1024;

export default defineCategory({
  id: 'ai-models',
  group: 'dev',
  label: 'AI models',
  description: 'Model weights and the model managers that store them (Hugging Face, Ollama).',
  defaultVerdict: 'call',
  rules: [
    {
      id: 'gguf',
      version: 1,
      on: 'file',
      match: all(isFile, ext('.gguf'), largerThan(10 * MB)),
      probe: 'gguf',
      evidence: ['.gguf model file'],
      confidence: 'medium',
      risk: 'manual',
      recoverability: 'unknown',
      explanation:
        'A quantized language-model file. Different quantizations of the same model are possible redundancies, not duplicates. Whether it can be downloaded again depends on where it came from.',
      cleanup:
        'If a model manager installed it, remove it with that manager; otherwise delete the file after checking its source.',
      recovery: 'Re-download from the model page (if it was not produced locally).',
    },
    {
      id: 'weights',
      version: 1,
      on: 'file',
      match: all(isFile, ext('.safetensors', '.onnx'), largerThan(10 * MB)),
      probe: 'safetensors',
      evidence: ['Model weights file (.safetensors / .onnx)'],
      confidence: 'medium',
      risk: 'manual',
      recoverability: 'unknown',
      explanation:
        'Model weights. Locally trained or fine-tuned weights cannot be downloaded again.',
      cleanup:
        'Prefer the model manager that installed it; otherwise check the source before deleting.',
      recovery: 'Re-download if it came from a public model hub.',
    },
    {
      // Unknown checkpoints are protected: they may be training results that took days to produce.
      id: 'checkpoint',
      version: 1,
      on: 'file',
      match: all(isFile, ext('.ckpt', '.pt', '.pth'), largerThan(50 * MB)),
      evidence: ['Checkpoint file (.ckpt / .pt / .pth) outside a known model manager'],
      confidence: 'medium',
      risk: 'protected',
      recoverability: 'irreplaceable',
      reclaimFraction: 0,
      explanation:
        'A checkpoint may be a locally trained or fine-tuned model. It is protected because it cannot be assumed to be downloadable again.',
      cleanup: 'Not offered for cleanup.',
      recovery: 'Not recoverable if it was trained locally.',
    },
    {
      id: 'huggingface-cache',
      version: 1,
      match: all(isDir, nameMatches('^models--.+--.+'), hasChild('snapshots', 'blobs')),
      evidence: ['Hugging Face hub cache layout (models--org--name with snapshots/blobs)'],
      confidence: 'high',
      risk: 'conditional',
      recoverability: 'redownloadable',
      ecosystem: 'Hugging Face',
      explanation:
        'A model downloaded through the Hugging Face hub library. It can be fetched again.',
      cleanup: 'huggingface-cli delete-cache   (interactive; newer versions: hf cache rm)',
      recovery: 'Downloaded again automatically the next time a script loads the model.',
    },
    {
      id: 'ollama-store',
      version: 1,
      match: all(dirNamed('models'), hasChild('manifests'), hasChild('blobs')),
      evidence: ['Ollama store layout (manifests + sha256 blobs)'],
      confidence: 'high',
      risk: 'conditional',
      recoverability: 'redownloadable',
      ecosystem: 'Ollama',
      explanation:
        'The Ollama model store. Models share blobs, so removing one model may free less than its size. Per-model sizes need Ollama itself.',
      cleanup: 'ollama list   then   ollama rm <model>   (do not delete files by hand).',
      recovery: 'ollama pull <model>',
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'Models/llama-3-8b-Q4_K_M.gguf': 4_900_000_000 },
        expect: 'root/Models/llama-3-8b-Q4_K_M.gguf',
        verdict: 'call',
      },
      {
        tree: {
          'ollama/models/manifests/registry/library/llama3/8b': 800,
          'ollama/models/blobs/sha256-abc': 4_000_000_000,
        },
        expect: 'root/ollama/models',
      },
    ],
    negative: [{ tree: { 'Models/notes.pt': 4000, 'Models/small.onnx': 100 } }],
  },
});

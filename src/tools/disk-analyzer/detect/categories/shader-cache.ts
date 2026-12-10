import { defineCategory } from '../defineCategory';
import { underPath } from '../match';

export default defineCategory({
  id: 'shader-cache',
  group: 'caches',
  label: 'Shader caches',
  description: 'Compiled GPU shader caches that games and drivers rebuild.',
  defaultVerdict: 'safe',
  rules: [
    {
      id: 'gpu-vendor-caches',
      version: 1,
      match: underPath(
        '(^|/)(NVIDIA/(DXCache|GLCache|ComputeCache)|AMD/(DxCache|GLCache|DxcCache|VkCache)|D3DSCache)$',
      ),
      evidence: ['Located in a GPU vendor / DirectX shader cache path'],
      confidence: 'high',
      risk: 'low',
      recoverability: 'auto',
      explanation:
        'Compiled shader cache. Rebuilt the next time a game or app runs (first load can stutter).',
      cleanup:
        'Windows Settings → System → Storage → Temporary files → "DirectX Shader Cache", or delete the folder.',
      recovery: 'Rebuilt automatically on the next launch.',
    },
    {
      id: 'steam-shadercache',
      version: 1,
      match: underPath('(^|/)steamapps/shadercache$'),
      evidence: ['Located at steamapps/shadercache'],
      confidence: 'high',
      risk: 'low',
      recoverability: 'auto',
      ecosystem: 'Steam',
      explanation: 'Steam pre-compiled shader cache for installed games.',
      cleanup:
        'Steam → Settings → Downloads → Clear Download Cache / delete the shadercache folder with Steam closed.',
      recovery: 'Steam rebuilds it when you launch each game.',
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'Local/NVIDIA/DXCache/a.bin': 4000, 'Local/NVIDIA/DXCache/b.toc': 10 },
        expect: 'root/Local/NVIDIA/DXCache',
      },
    ],
    negative: [{ tree: { 'Projects/DXCache/a.bin': 4000 } }],
  },
});

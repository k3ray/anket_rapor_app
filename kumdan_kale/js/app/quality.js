// Cihaza göre görüntü ayarları. Çözünürlük ayrıca kare süresine göre canlı ayarlanır.
const LEVELS = {
  akici: { tint: false, occlusion: 0, spray: 900, crumbs: 0, clods: 350, grid: 224, voxel: 1 / 44, pixels: 1.0, msaa: 0, shadow: 1536, shadowTaps: 10, ssr: 0, sky: [2048, 640], cloudSteps: 18, anisotropy: 2, fineWater: false, waterStep: 0.125, outerStep: 0.32, grass: 900 },
  dengeli: { tint: true, occlusion: 0.8, spray: 2600, crumbs: 260, clods: 900, grid: 256, voxel: 1 / 54, pixels: 1.5, msaa: 4, shadow: 2048, shadowTaps: 14, ssr: 12, sky: [2560, 768], cloudSteps: 26, anisotropy: 4, fineWater: true, waterStep: 0.09, outerStep: 0.25, grass: 2200 },
  yuksek: { tint: true, occlusion: 0.85, spray: 5000, crumbs: 620, clods: 2000, grid: 384, voxel: 1 / 72, pixels: 2.0, msaa: 4, shadow: 4096, shadowTaps: 20, ssr: 22, sky: [4096, 1024], cloudSteps: 40, anisotropy: 8, fineWater: true, waterStep: 0.0625, outerStep: 0.2, grass: 5200 },
};
export const QUALITY_NAMES = { akici: 'Akıcı', dengeli: 'Dengeli', yuksek: 'Yüksek' };

export function chooseQuality(saved) {
  const phone = matchMedia('(pointer: coarse)').matches, cores = navigator.hardwareConcurrency || 4, memory = navigator.deviceMemory || 8;
  const auto = phone ? (cores <= 4 || memory <= 3 ? 'akici' : 'dengeli') : cores >= 6 ? 'yuksek' : 'dengeli';
  const name = LEVELS[saved] ? saved : auto;
  return { name, ...LEVELS[name] };
}

// Kalıpları arka planda üretir; oyun akışı takılmaz.
import { buildMold } from './molds.js';

self.onmessage = ({ data: { key, id, voxel, n } }) => {
  const { grid, mesh, columns } = buildMold(id, voxel, n);
  self.postMessage({ key, grid: { ...grid }, mesh, columns }, [
    grid.data.buffer, grid.busy.buffer, mesh.position.buffer, mesh.normal.buffer, mesh.ao.buffer, mesh.index.buffer, columns.top.buffer, columns.flow.buffer,
  ]);
};

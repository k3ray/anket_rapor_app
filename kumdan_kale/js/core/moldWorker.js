// Kalıpları ve aşınan yapıların ağını arka planda üretir; oyun akışı takılmaz.
import { addCrumbs } from './crumbs.js';
import { buildMold } from './molds.js';
import { SDFGrid } from './sdf.js';

const parts = (mesh) => [mesh.position.buffer, mesh.normal.buffer, mesh.ao.buffer, mesh.index.buffer];

self.onmessage = ({ data: { key, id, voxel, n, density, ticket, grid: raw } }) => {
  if (ticket) {
    const mesh = addCrumbs(SDFGrid.from(raw).mesh(), raw.h, density);
    self.postMessage({ ticket, mesh }, parts(mesh));
    return;
  }
  const { grid, mesh: bare, columns } = buildMold(id, voxel, n), mesh = addCrumbs(bare, grid.h, density);
  self.postMessage({ key, grid: { ...grid }, mesh, columns }, [grid.data.buffer, grid.busy.buffer, columns.top.buffer, columns.flow.buffer, ...parts(mesh)]);
};

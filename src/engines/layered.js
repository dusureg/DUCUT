/**
 * Layered (composite) panel analysis. Pure functions, units: mm, kg/m3, price per m2.
 *
 * A layer: { name, thickness (mm), density? (kg/m3), pricePerM2?, grain?: 'none'|'along'|'across' }.
 * Layers are listed from the top face to the bottom face.
 *
 * "Balanced" only means the stack is a mirror image about its mid-plane (same thickness, density and grain
 * direction at matching distances from the faces). It is a warping warning sign, not a structural analysis.
 */
const TOLERANCE = 1e-6;
const same = (a, b) => (a === undefined || b === undefined ? a === b : Math.abs(a - b) <= TOLERANCE);

export function analyzeLayers(layers) {
  if (!Array.isArray(layers) || layers.length === 0) throw new RangeError('A layered material needs at least one layer');
  for (const layer of layers) {
    if (!Number.isFinite(layer.thickness) || layer.thickness <= 0) throw new RangeError('Every layer needs a positive thickness');
  }
  const totalThickness = layers.reduce((sum, layer) => sum + layer.thickness, 0);

  const withDensity = layers.filter((layer) => Number.isFinite(layer.density));
  const missingDensity = layers.length - withDensity.length;
  // kg/m2 = density (kg/m3) x thickness (m)
  const weightPerM2 = withDensity.reduce((sum, layer) => sum + (layer.density * layer.thickness) / 1000, 0);

  const withPrice = layers.filter((layer) => Number.isFinite(layer.pricePerM2));
  const missingPrice = layers.length - withPrice.length;
  const costPerM2 = withPrice.reduce((sum, layer) => sum + layer.pricePerM2, 0);

  const mismatches = [];
  for (let i = 0; i < Math.floor(layers.length / 2); i += 1) {
    const top = layers[i];
    const bottom = layers[layers.length - 1 - i];
    if (!same(top.thickness, bottom.thickness) || !same(top.density, bottom.density) || (top.grain ?? 'none') !== (bottom.grain ?? 'none')) {
      mismatches.push(i);
    }
  }

  return {
    layerCount: layers.length,
    totalThickness,
    // null when no layer has a density, so a missing value is never shown as 0
    weightPerM2: withDensity.length > 0 ? weightPerM2 : null,
    missingDensity,
    costPerM2: withPrice.length > 0 ? costPerM2 : null,
    missingPrice,
    balanced: mismatches.length === 0,
    mismatches,
  };
}

/** Weight of one sheet in kg, or null if any layer has no density (a partial weight would be misleading). */
export function sheetWeight(layers, lengthMm, widthMm) {
  const analysis = analyzeLayers(layers);
  if (analysis.missingDensity > 0 || analysis.weightPerM2 === null) return null;
  return analysis.weightPerM2 * ((lengthMm / 1000) * (widthMm / 1000));
}

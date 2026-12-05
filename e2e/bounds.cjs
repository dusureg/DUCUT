// Checks that every text element of every previewed label stays inside the label, for several templates and parts.
module.exports = async function boundsCheck(page, check, tag) {
  const selectOnly = async (code) => {
    await page.locator('#lbl-all').uncheck();
    await page.locator('tbody tr', { hasText: code }).locator('input[type=checkbox]').check();
    await page.waitForTimeout(150);
  };
  const violations = () => page.evaluate(() => {
    const out = [];
    document.querySelectorAll('#lbl-preview svg').forEach((svg, i) => {
      const [, , W, H] = svg.getAttribute('viewBox').split(' ').map(Number);
      svg.querySelectorAll('text').forEach((t) => {
        const b = t.getBBox();
        if (b.x < -0.3 || b.y < -0.3 || b.x + b.width > W + 0.3 || b.y + b.height > H + 0.3) out.push(`#${i} "${t.textContent.slice(0, 25)}" x=${b.x.toFixed(1)}..${(b.x + b.width).toFixed(1)} y=${b.y.toFixed(1)}..${(b.y + b.height).toFixed(1)} of ${W}x${H}`);
      });
    });
    return out;
  });
  for (const template of ['mini', 'compact', 'standard', 'large']) {
    await page.selectOption('#lbl-template', template);
    for (const code of ['KIT-001', 'KIT-003', 'KIT-010', 'KIT-011']) {
      await selectOnly(code);
      const v = await violations();
      check(`[${tag}] ${template} label, part ${code}: all text inside the label`, v.length === 0, v.slice(0, 3).join(' ; '));
    }
  }
  await page.selectOption('#lbl-template', 'standard');
  await page.locator('#lbl-all').check();
};

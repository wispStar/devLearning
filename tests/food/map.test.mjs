import assert from "node:assert/strict";
import test from "node:test";
import { frame, located, onMap, pointAt } from "../../lib/food/map.mjs";

test("高德坐标与地图像素往返，标记均落在图内", () => {
  const shops = [
    { lng: 116.4, lat: 39.92 },
    { lng: 116.42, lat: 39.91 },
  ];
  const view = frame(shops, { lng: 116.41, lat: 39.9 });
  for (const shop of shops) {
    const { x, y } = onMap(shop, view);
    assert.ok(x > 0 && y > 0 && x < 1 && y < 1);
    assert.deepEqual(pointAt(view, x, y), shop);
  }
  assert.equal(located({ lng: null, lat: null }), false);
  assert.equal(frame([shops[0]]).zoom, 16);
});

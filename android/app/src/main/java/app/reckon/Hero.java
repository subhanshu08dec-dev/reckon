package app.reckon;

import android.graphics.Path;

/** The character's outline. Written by scripts/art/hero.mjs, in a box of 160 by 132. */
final class Hero {
  static final float[][] ROOTS = { { 46.5f, 95.4f }, { 42.4f, 83f }, { 45.1f, 70.9f }, { 54.4f, 60.4f }, { 112.6f, 96.8f }, { 117.4f, 85.1f }, { 115.6f, 72.4f }, { 106.1f, 60.7f }, { 70.9f, 53.3f }, { 90.4f, 53.5f } };
  static final float[][] EYES = { { 62f, 87f, 7.2f, 13.2f, -7f }, { 95f, 86f, 10f, 15.6f, 3f } };
  static Path head() { Path p = new Path(); p.moveTo(33f, 82f); p.cubicTo(33f, 44.3f, 127f, 44.3f, 127f, 82f); p.cubicTo(127.5f, 108.6f, 105.8f, 119f, 80f, 119f); p.cubicTo(54.2f, 119f, 32.5f, 108.6f, 33f, 82f); p.close(); return p; }
  static Path[] hair() {
    Path[] all = new Path[10];
    Path p;
    p = all[0] = new Path(); p.moveTo(67.4f, 87f); p.lineTo(47.7f, 105.7f); p.quadTo(44.7f, 114.6f, 36.3f, 118.6f); p.quadTo(40.8f, 103.7f, 36.6f, 88.6f); p.close();
    p = all[1] = new Path(); p.moveTo(65.9f, 82.4f); p.lineTo(38.2f, 93.3f); p.quadTo(19.4f, 89f, 12.2f, 71.1f); p.quadTo(24.4f, 76.5f, 37.3f, 73f); p.close();
    p = all[2] = new Path(); p.moveTo(66.9f, 77.8f); p.lineTo(36f, 79f); p.quadTo(18.7f, 65.8f, 20.8f, 44.1f); p.quadTo(30.2f, 56.8f, 45.7f, 60.1f); p.close();
    p = all[3] = new Path(); p.moveTo(70.4f, 73.9f); p.lineTo(41.4f, 65.1f); p.quadTo(30.5f, 42.6f, 44.3f, 21.8f); p.quadTo(47.3f, 39.4f, 61.3f, 50.5f); p.close();
    p = all[4] = new Path(); p.moveTo(92.2f, 87.5f); p.lineTo(122.2f, 92.2f); p.quadTo(119.7f, 102.7f, 124.7f, 112.4f); p.quadTo(117.7f, 110.6f, 112.3f, 105.7f); p.close();
    p = all[5] = new Path(); p.moveTo(94f, 83.2f); p.lineTo(123.5f, 76f); p.quadTo(126.4f, 91.7f, 140.7f, 98.9f); p.quadTo(130.2f, 100.3f, 121f, 95f); p.close();
    p = all[6] = new Path(); p.moveTo(93.3f, 78.4f); p.lineTo(115.7f, 61.6f); p.quadTo(129.3f, 74.5f, 147.7f, 70.9f); p.quadTo(137.7f, 80f, 124.2f, 80.8f); p.close();
    p = all[7] = new Path(); p.moveTo(89.8f, 74f); p.lineTo(99.4f, 50.7f); p.quadTo(121.9f, 38.5f, 144.3f, 50.8f); p.quadTo(128.9f, 53.6f, 119f, 65.7f); p.close();
    p = all[8] = new Path(); p.moveTo(76.6f, 71.2f); p.lineTo(55.9f, 52.8f); p.quadTo(55.8f, 19.9f, 85.3f, 5.1f); p.quadTo(75.7f, 25.9f, 83.9f, 47.4f); p.close();
    p = all[9] = new Path(); p.moveTo(83.9f, 71.3f); p.lineTo(78.5f, 47.2f); p.quadTo(95f, 22.6f, 124.6f, 24.3f); p.quadTo(109.1f, 34.9f, 104.7f, 53.2f); p.close();
    return all;
  }
  private Hero() { }
}

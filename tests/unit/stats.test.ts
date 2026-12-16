import { describe, expect, it } from "vitest";
import { binomialUpperTail, mad, mean, median, modifiedZ, ols, quantile, solve } from "@/domain/stats";

describe("istatistik yardımcıları", () => {
  it("ortalama, medyan ve çeyrekler", () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(median([5, 1, 3])).toBe(3);
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
    expect(quantile([1, 2, 3, 4, 5], 1)).toBe(5);
  });

  it("MAD ve değiştirilmiş z skoru aykırı değeri yakalar", () => {
    const ref = [10, 11, 9, 10, 12, 10, 9, 11];
    expect(mad(ref)).toBeGreaterThan(0);
    expect(Math.abs(modifiedZ(10, ref))).toBeLessThan(1);
    expect(modifiedZ(30, ref)).toBeGreaterThan(3.5);
    expect(modifiedZ(-10, ref)).toBeLessThan(-3.5);
  });

  it("doğrusal sistemi çözer", () => {
    const x = solve(
      [
        [2, 1],
        [1, 3],
      ],
      [5, 10],
    );
    expect(x[0]).toBeCloseTo(1, 8);
    expect(x[1]).toBeCloseTo(3, 8);
  });

  it("OLS bilinen katsayıları geri bulur", () => {
    const X: number[][] = [];
    const y: number[] = [];
    for (let i = 0; i < 50; i++) {
      const a = i / 10;
      const b = Math.sin(i);
      X.push([1, a, b]);
      y.push(2 + 3 * a - 1.5 * b);
    }
    const beta = ols(X, y);
    expect(beta[0]).toBeCloseTo(2, 4);
    expect(beta[1]).toBeCloseTo(3, 4);
    expect(beta[2]).toBeCloseTo(-1.5, 4);
  });

  it("binom üst kuyruk olasılığı", () => {
    expect(binomialUpperTail(10, 0, 0.3)).toBeCloseTo(1, 10);
    expect(binomialUpperTail(10, 10, 0.5)).toBeCloseTo(1 / 1024, 10);
    expect(binomialUpperTail(20, 15, 0.1)).toBeLessThan(1e-8);
  });
});

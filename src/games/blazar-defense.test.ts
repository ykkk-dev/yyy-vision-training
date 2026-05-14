import { test, expect } from 'bun:test';
import { generateGrid } from './blazar-defense';

test('generateGrid(3) has 9 elements containing exactly 1–9', () => {
  const grid = generateGrid(3);
  expect(grid).toHaveLength(9);
  expect([...grid].sort((a, b) => a - b)).toEqual([1,2,3,4,5,6,7,8,9]);
});

test('generateGrid(4) has 16 elements containing exactly 1–16', () => {
  const grid = generateGrid(4);
  expect(grid).toHaveLength(16);
  expect([...grid].sort((a, b) => a - b)).toEqual(
    Array.from({ length: 16 }, (_, i) => i + 1)
  );
});

test('generateGrid(5) has 25 elements containing exactly 1–25', () => {
  const grid = generateGrid(5);
  expect(grid).toHaveLength(25);
  expect([...grid].sort((a, b) => a - b)).toEqual(
    Array.from({ length: 25 }, (_, i) => i + 1)
  );
});

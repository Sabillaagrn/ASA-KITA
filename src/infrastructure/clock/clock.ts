import { Injectable } from '@nestjs/common';

/** Jam disuntikkan agar perhitungan waktu (skor L, tenggat) deterministik dan dapat diuji (NFR-029). */
@Injectable()
export class Clock {
  private fixed: Date | null = null;
  now(): Date {
    return this.fixed ? new Date(this.fixed.getTime()) : new Date();
  }
  /** Hanya untuk pengujian. */
  setFixed(d: Date | null): void {
    this.fixed = d;
  }
  advance(ms: number): void {
    this.fixed = new Date(this.now().getTime() + ms);
  }
}

export const HOUR = 3_600_000;
export const MINUTE = 60_000;
export const DAY = 86_400_000;
export const addMs = (d: Date, ms: number): Date => new Date(d.getTime() + ms);

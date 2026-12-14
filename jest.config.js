/**
 * Jest — tiga project (Task 04 strategi testing):
 *   unit         test/unit/**\/*.spec.ts            fungsi murni, tanpa DB
 *   integration  test/integration/**\/*.spec.ts     service + PostgreSQL (DB asa_kita_test)
 *   e2e          test/e2e/**\/*.e2e-spec.ts         HTTP (supertest pada createApp) + PostgreSQL
 * Integration & e2e: setiap suite me-reset skema DB test (migrate reset + latest) → wajib --runInBand.
 * Transpile-only (isolatedModules) agar cepat; pemeriksaan tipe dilakukan `npm run typecheck`.
 */
const transform = { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.jest.json' }] };
const base = { testEnvironment: 'node', moduleFileExtensions: ['ts', 'js', 'json'], rootDir: '.', transform };

module.exports = {
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/test/unit/**/*.spec.ts'] },
    {
      ...base,
      displayName: 'integration',
      testMatch: ['<rootDir>/test/integration/**/*.spec.ts'],
      setupFiles: ['<rootDir>/test/helpers/test-env.ts'],
    },
    {
      ...base,
      displayName: 'e2e',
      testMatch: ['<rootDir>/test/e2e/**/*.e2e-spec.ts'],
      setupFiles: ['<rootDir>/test/helpers/test-env.ts'],
    },
  ],
  testTimeout: 120000,
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts', '!src/database/db.types.ts'],
  coverageDirectory: 'coverage',
};

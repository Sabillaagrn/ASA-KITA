# Contoh Alur API

Semua contoh di bawah **diambil dari test e2e yang dijalankan dan lulus**:
- `test/e2e/auth-rbac.e2e-spec.ts`
- `test/e2e/full-flow.e2e-spec.ts`
- `test/e2e/support-modules.e2e-spec.ts`

Header umum yang tidak ditulis ulang di setiap contoh: `Authorization: Bearer <token>` dan `Idempotency-Key: <uuid>` (wajib untuk semua POST terautentikasi). ID disingkat.

## 1. Registrasi → OTP → login

```http
POST /api/v1/auth/register
{ "name": "Rina", "phone": "+6281199000001", "districtId": "DEV-CIBIRU", "password": "…", "ageConfirmed": true, "consentVersion": "…", "email": null }
→ 202 { "data": { "otpChallengeId": "…", "expiresAt": "…", "resendAvailableAt": "…", "digits": 4, "maskedPhone": "+6281****001" } }

POST /api/v1/auth/otp/verify            { "otpChallengeId": "…", "code": "1234" }
→ 200 (cookie asa_session + asa_csrf; data.token untuk Bearer)
   kode salah → 422 OTP_INVALID, details.attemptsLeft = 4

POST /api/v1/auth/login                 { "phone": "+6281199000001", "password": "…" }
→ 200; sandi salah → 401 INVALID_CREDENTIALS
```

Bentuk persis field registrasi/OTP ada di `openapi.yaml` (`/auth/register`, `/auth/otp/verify`).

## 2. Organisasi → verifikasi (CP dulu, lalu organisasi)

```http
POST /organizations   { name, categoryCode: "DAPUR_UMUM_POSKO", addressLine, districtId, lat, lng, description, positionTitle }
→ 201 { status: "DRAF", organizationId, membershipId }

POST /organizations/current/submit
→ 422 EVIDENCE_REQUIRED        (sebelum berkas diunggah)

# DOK_ORGANISASI (subjek ORGANISASI); KTP + SURAT_CP (subjek CP = membershipId)
POST /files/upload-intents { kind: "KTP", subjectType: "CP", subjectId: membershipId, contentType: "image/png", sizeBytes: 68 }
PUT  /files/{fileId}/content   (body biner)

POST /organizations/current/submit
→ 200 { status: "MENUNGGU_VERIFIKASI", membershipStatus: "MENUNGGU_VERIFIKASI" }

# Admin
PUT  /admin/subjects/ORGANISASI/{orgId}/checklist  { items: [{ itemCode: "CK-ORG-01", result: "LOLOS" }, … CK-ORG-04] }
POST /admin/subjects/ORGANISASI/{orgId}/decision   { decision: "TERVERIFIKASI" }
→ 422 PRIMARY_CP_NOT_VERIFIED  (CP Utama belum terverifikasi, BR-19)
PUT  /admin/subjects/CP/{membershipId}/checklist   (CK-CP-01..04)
POST /admin/subjects/CP/{membershipId}/decision    { decision: "TERVERIFIKASI" }
POST /admin/subjects/ORGANISASI/{orgId}/decision   { decision: "TERVERIFIKASI" }  → 200
```

## 3. Pengajuan → verifikasi → skor

```http
POST /aid-requests { catalogItemId: "BRG-SELIMUT", qtyRequested: 20, beneficiaries: 40, vulnerableCount: 37,
                     urgency: "MENDESAK", reasonText: "…", honestyDeclared: true }
→ 201 { status: "DIAJUKAN", displayStep: { step: 1 }, quota: { active: 1, limit: 2, exceptionAppealId: null } }
   teks memuat kata terlarang → 422 BLOCKED_WORDS, details.words = ["…"]

POST /admin/subjects/PENGAJUAN/{id}/decision { decision: "TERVERIFIKASI" }   (setelah CK-REQ-01..05)
→ 200 { …, score: { sStored: "78.3", sDisplay: 78 } }
```

## 4. Hibah → kandidat → matching (dengan konkurensi)

```http
POST /donations { catalogItemId: "BRG-SELIMUT", qtyTotal: 50, condition: "BARU", pickup: { lat, lng, address, districtId },
                  readyFrom, readyUntil, preferredMethod: "METODE_2", photoFileIds: [FOTO_HIBAH], eligibilityDeclared: true }
→ 201

POST /admin/candidate-runs { donationId }
→ 201 { candidateRunId, algorithmVersion: "score-v1",
        candidates: [{ rank: 1, recommended: true, aidRequestId, allocationQty: 20, distanceKm: "1.2",
                       score: { sStored: "78.3", sDisplay: 78, u: 100, k: 93, l: 0, p: 100 },
                       organization: { category: "Dapur umum/Posko bencana", districtName: "Cibiru (DUMMY)" } }] }

# Dua Admin mengirim bersamaan:
POST /admin/matches { candidateRunId, donationId, aidRequestId, checklist: [CK-MAT-01..04 LOLOS] }
→ satu 201 { matchId, status: "DICOCOKKAN" }, satu 409 ACTIVE_MATCH_EXISTS
   peringkat ≠ 1 → wajib selectionReason + CK-MAT-05; makanan → CK-MAT-06
```

## 5. Donatur setuju Metode 2 → ongkir → kirim → terima → selesai

```http
POST /donor/matches/{matchId}/approve { deliveryMethod: "METODE_2" }
→ 200 { status: "DISETUJUI_DONATUR", shipment: { id, status: "MENUNGGU_RINCIAN" },
        recipient: { category, districtName } }

PUT /admin/shipments/{id}/method2-details { courierServiceId, estimatedFee: 25000,
                                            paymentMode: "DIBAYAR_ORG_SAAT_PESAN", pickupSchedule }
→ 200 { status: "MENUNGGU_PERSETUJUAN_ONGKIR", quote: { id, version, amount: 25000 } }
   jasa non-COD + BAYAR_DI_TUJUAN → 400

GET /shipments/{id}   (sebagai CP)
→ data.donor = { "label": "Donatur Anonim" }; TANPA donationId, matchId, alamat/kontak Donatur

POST /shipments/{id}/quotes/{quoteId}/approve { version }      (CP: SETUJUI_ONGKIR) → SIAP_DIKIRIM
   version salah → 409 VERSION_CONFLICT; setelah kedaluwarsa (job) → 409 ALREADY_DECIDED
POST /admin/shipments/{id}/booking { bookingRef, courierName, courierContact, actualFee: 25000 } → KURIR_DIPESAN
POST /shipments/{id}/dispatch { proofFileIds: [BUKTI_KIRIM] }                                 → DIKIRIM
POST /shipments/{id}/receipt { photoFileIds: [BUKTI_TERIMA], qtyOk: true, fitOk: true, qtyReceived: 20, rating: 5 } → 201 DITERIMA
POST /admin/shipments/{id}/complete { ckShp05: "LOLOS" }
→ 200 { status: "SELESAI", aidRequest: { status: "TERPENUHI", qtyFulfilled: 20 },
        donation: { status: "TERVERIFIKASI", qtyDistributed: 20 } }   ← sisa hibah 30 tetap tersedia (KU-5)
```

## 6. Banding penolakan

```http
POST /appeals { type: "PENOLAKAN_PENGAJUAN", decisionId, body: "…(20–1000)" }  → 201 DIAJUKAN
   kedua kali → 409 APPEAL_EXISTS; > 30 hari → 410 DEADLINE_PASSED
POST /admin/appeals/{id}/claim     (Admin pemutus awal → 403 CONFLICT_OF_INTEREST)
POST /admin/appeals/{id}/decision { decision: "DITERIMA", reason }
→ 200 { effect: { transition: "T-REQ-09", subjectStatus: "DIAJUKAN" } }
```

## 7. Laporan kendala diselesaikan Admin

```http
POST /reports { type: "KENDALA", subjectType: "PENGIRIMAN", subjectId, body }      (CP, saat DIKIRIM) → 201
POST /admin/reports/{id}/resolve { resolutionCode, outcome: "DITERIMA", qtyReceived: 18, proofFileIds: [BUKTI_TERIMA dari CP] }
→ 200 { status: "SELESAI", shipment: { status: "DITERIMA", qtyReceived: 18 } }
   outcome GAGAL → shipment GAGAL, matching DIBATALKAN, pengajuan & hibah dilepas
```

## 8. Notifikasi

```http
GET /notifications?limit=20
→ 200 { data: [{ id, eventCode: "VERIFICATION_DECIDED", title: "Hasil verifikasi", readAt: null, … }],
        meta: { pagination: { nextCursor, limit }, unreadCount: 3 } }
POST /notifications/{id}/read → 200 { readAt }        (milik orang lain → 404)
```

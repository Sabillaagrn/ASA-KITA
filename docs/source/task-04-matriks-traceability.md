# Task 04 — Matriks Traceability

| Item | Nilai |
|---|---|
| Versi | 0.1 |
| Dasar | SKPL v0.2 §4 (131 FR), §3.2 (BR), §12 (NFR); dokumen Task 04 |
| Cara baca | Setiap FR SKPL dipetakan ke modul kode, tabel, endpoint atau job, transisi/bagian desain, dan uji. "—" berarti tidak memerlukan elemen tersebut |

Singkatan dokumen: **DB** = desain database, **SM** = desain state machine, **Matching** = desain matching & pengiriman, **Keamanan** = desain keamanan & RBAC, **Arsitektur** = arsitektur backend, **TC-xxx** = test case di strategi testing.

## 1. FR → desain teknis

| FR | Modul SKPL | Modul kode | Tabel | Endpoint / job | Transisi / bagian desain | Uji |
|---|---|---|---|---|---|---|
| FR-002 | M01 | identity | accounts, consents, otp_challenges | POST /auth/register | T-ACC-01 | TC unit DTO; API |
| FR-003 | M01 | identity | accounts, sessions | POST /auth/login | Keamanan §2.2 | API login |
| FR-004 | M01 | identity | sessions, otp_challenges | POST /auth/password-reset/*, /auth/logout | Keamanan §2.3 | API |
| FR-005 | M03 | verification | verification_decisions, checklist_results | POST /admin/subjects/{t}/{id}/decision | T-*-02..05 | TC-SM-10 |
| FR-008 | M16 | identity | accounts | POST /auth/register | — | Unit |
| FR-009 | M16 | identity | consents | GET/POST /me/consents | — | API |
| FR-010 | M16 | identity | accounts | PATCH /me | — | API |
| FR-011 | M01 | admin-governance | admin_profiles, admin_permissions, admin_requests | /admin/admin-requests* | T-ADM-01/02; Keamanan §6 | TC-AUTH-07, TC-BOOT |
| FR-013 | M04 | aid-request | aid_requests | POST /aid-requests | Matching §5 | TC-CON-04 |
| FR-014 | M04 | appeal-report | appeals, aid_requests | POST /appeals | T-APL | API |
| FR-015 | M04 | aid-request | blocked_words | POST /aid-requests | — | Unit |
| FR-016 | M04 | aid-request | — | GET /aid-requests/preview | — | Kontrak (identik DonorCardView) |
| FR-017 | M04 | aid-request | status_transitions | GET /aid-requests | SM §9 | Unit displayStep |
| FR-018 | M04 | aid-request | aid_requests | PUT /aid-requests/{id} | T-REQ-03 | API |
| FR-019 | M04 | aid-request | aid_requests, matches | POST /aid-requests/{id}/cancel | T-REQ-07 | TC-SM |
| FR-020 | M05 | donation | donations, files | POST /donations | T-ITM-01 | API |
| FR-021 | M05 | donation | donations | POST /donations | T-ITM-01 | API |
| FR-024 | M05 | donation | donations | PUT /donations/{id}, /withdraw | T-ITM-03/07 | TC-SM |
| FR-025 | M03 | verification | (query antrean) | GET /admin/queues/{type} | TO-07/08 | API |
| FR-026 | M03 | files | files | GET /files/{id}/view-url | Keamanan §5.2 | TC-AUTH-08, TC-PRIV-06 |
| FR-027 | M03 | verification | checklist_results, score_snapshots | .../decision | T-REQ-02, T-ITM-02 | API |
| FR-028 | M03 | verification | field_visits | POST /admin/field-visits | — | API |
| FR-029 | M06 | scoring | score_snapshots | (internal) | Matching §1 | TC-MAT-01..08 |
| FR-030 | M14 | reporting | (view) | GET /admin/kpis | — | API |
| FR-031 | M07 | matching | candidate_runs, candidate_entries | POST /admin/candidate-runs | Matching §2 | TC-MAT |
| FR-032 | M07 | matching | donations | GET /admin/match-queue | Matching §2.2 | Unit |
| FR-033 | M07 | matching | matches | (efek transisi) | T-REQ-06, E8 | TC-MAT-14 |
| FR-034 | M07 | notification | outbox_events, notifications | — | Outbox | Integration |
| FR-035 | M07 | matching | — | GET /donor/matches | Presenter DonorMatchView | Kontrak |
| FR-036 | M07 | matching | matches, shipments | POST /donor/matches/{id}/approve | T-MAT-02, T-SHP-01 | TC-PRIV-05 |
| FR-037 | M07 | matching | matches | POST /donor/matches/{id}/reject | T-MAT-03 | API |
| FR-038 | M07 | matching | matches | Job match.expire | T-MAT-04 | TC-CON-03 |
| FR-039 | M07 | matching | flags | (efek T-MAT-03) | BR-18 | Unit |
| FR-040 | M07 | verification | flags | DELETE /admin/flags/{id}, /admin/suspensions | — | API |
| FR-041 | M07 | donor | donor_profiles, matches | PATCH /donor-profile | T-MAT-02 | TC-PRIV-03 |
| FR-042 | M07 | reporting | — | (tidak ada endpoint) | — | Uji registri route |
| FR-043 | M08 | shipping | shipments | POST /shipments/{id}/dispatch | T-SHP-10 | TC-SM-01 |
| FR-044 | M08 | notification | notifications | (efek T-SHP-10) | Template CpView | TC-PRIV-04 |
| FR-045 | M09 | shipping | receipt_confirmations, files | POST /shipments/{id}/receipt | T-SHP-13 | API |
| FR-046 | M09 | shipping | shipments | POST /admin/shipments/{id}/complete | T-SHP-14 | TC-SM-05 |
| FR-048 | M09 | shipping | files | POST /admin/shipments/{id}/reupload-request | — | API |
| FR-049 | M09 | appeal-report | reports | POST /reports, /admin/reports/{id}/resolve | T-SHP-12/13 | API |
| FR-050 | M10 | appeal-report | appeals | POST /appeals | T-APL-01 | API |
| FR-051 | M10 | appeal-report | reports | POST /reports | T-RPT-01 | API |
| FR-052 | M11 | notification | notifications, push_subscriptions | GET /notifications | Outbox | Integration |
| FR-053 | M11 | notification | notifications | (adapter MessageSender) | Arsitektur §5 | Integration (Fake) |
| FR-054 | M13 | audit | audit_log | (semua transisi) | I-8 | TC-AUD-02 |
| FR-055 | M14 | reporting | (view) | GET /public/metrics | — | API |
| FR-056 | M14 | reporting | (view) | GET /admin/kpis | — | — |
| FR-058 | M15 | master-data | volunteers | /admin/master/volunteers | — | API |
| FR-059 | M15 | master-data | support_partners | /admin/master/support-partners | — | API |
| FR-060 | M06 | scoring | config_versions | /admin/config-versions* | Matching §3 | TC-MAT-12 |
| FR-061 | M01 | identity | otp_challenges | POST /auth/otp/verify, /resend | T-ACC-02; Keamanan §2.1 | Rate limit; TC-AUTH |
| FR-062 | M15 | master-data | catalog_items | /admin/master/catalog-items | — | API |
| FR-063 | M15 | master-data | districts | /master/districts | — | API |
| FR-064 | M04 | aid-request, donation | aid_requests, donations | POST /aid-requests, /donations | — | API |
| FR-065 | M05 | donation | donations | POST /donations | — | Unit |
| FR-066 | M07 | matching | matches | POST /admin/matches | T-MAT-01 | API |
| FR-067 | M09 | shipping | receipt_confirmations | POST /shipments/{id}/receipt | — | Unit |
| FR-068 | M16 | identity, privacy | accounts, pseudonyms, … | POST/DELETE /me/deletion-request | T-ACC-07/08 | TC-SM-11, TC-AUD-03 |
| FR-069 | M16 | identity | audit_log | GET /me/file-access-history | — | API |
| FR-070 | M16 | identity | accounts | PATCH /me, /me/phone-change | — | API |
| FR-071 | M16 | donor | donor_profiles | PATCH /donor-profile | — | API |
| FR-072 | M03 | files | files (pratinjau) | GET /files/{id}/view-url | Keamanan §5.2 | Integration watermark |
| FR-073 | M13 | audit | audit_log, audit_checkpoints | POST /admin/audit-integrity-checks | Job audit.verify | TC-AUD-01 |
| FR-074 | M10 | appeal-report | appeals | POST /admin/appeals/{id}/claim | BR-29 | TC-AUTH |
| FR-075 | M15 | master-data | support_partners | /admin/master/support-partners | — | API |
| FR-076 | M15 | master-data | support_partners, files | /admin/master/support-partners | Keamanan §5.2 | API |
| FR-077 | M14 | reporting | — | GET /admin/search | — | API |
| FR-078 | M14 | reporting | (view) | GET /admin/kpis | — | — |
| FR-079 | M04 | platform | idempotency_keys | Semua POST | Matching §6.1 | TC-CON-05 |
| FR-080 | M02 | organization | organizations, cp_memberships | POST /organizations | T-ORG-01 | API |
| FR-081 | M02 | organization | cp_memberships (partial unique PRIMARY) | — | I-6 | TC-AUTH-11 |
| FR-082 | M02 | organization | accounts, organizations, cp_memberships | — | DB §4 | Integration |
| FR-083 | M02 | organization | cp_memberships (partial unique account) | POST /organizations, invitations | DB §3.2 | Integration |
| FR-084 | M03 | organization | files | POST /organizations/current/submit | T-ORG-02 | API |
| FR-085 | M03 | files | files (KTP, SURAT_CP) | PUT /files/{id}/content | Keamanan §5.2 | TC-PRIV |
| FR-086 | M03 | aid-request | cp_memberships, organizations | POST /aid-requests | Policy request.manage | TC-AUTH-01 |
| FR-087 | M04 | aid-request | aid_requests | POST /aid-requests | T-REQ-01 | API |
| FR-088 | M02 | organization | organizations | PATCH /organizations/current | T-ORG-07 | TC-SM |
| FR-089 | M02 | organization | org_duplicate_candidates | GET /admin/duplicates | DB §3.2 (trigram) | Integration contoh 3 pasangan |
| FR-090 | M05 | donation | donations | POST /donations | — | API |
| FR-091 | M08 | shipping | shipments, shipping_quotes | PUT /donor/shipments/{id}/method1-details | T-SHP-02a/b | TC-SM |
| FR-092 | M08 | shipping | shipments, shipping_quotes | PUT /admin/shipments/{id}/method2-details | T-SHP-03/03b | TC-SM |
| FR-093 | M08 | notification | notifications | (efek T-QUO-01) | Outbox | Integration |
| FR-094 | M08 | shipping | shipping_quotes | POST .../quotes/{id}/approve|reject | T-QUO-02/03, T-SHP-04/05 | TC-CON-02 |
| FR-095 | M08 | shipping | shipping_quotes | POST /shipments/{id}/fee-revision, booking | T-SHP-07/08/09 | TC-SM-02/03 |
| FR-096 | M08 | shipping | shipments | PUT /shipments/{id}/payment-status | — | API |
| FR-097 | M08 | shipping | files | POST /shipments/{id}/dispatch | T-SHP-10 | TC-SM |
| FR-098 | M08 | shipping | shipments | (efek T-SHP-05/09) | SM §6 | TC-SM-03 |
| FR-099 | M08 | audit | audit_log, change_history | Endpoint Admin shipping | — | Integration |
| FR-100 | M03 | verification | checklist_results, donor_profiles | .../decision, .../request-ktp | T-DON | API |
| FR-101 | M03 | verification | (read model) | GET /admin/subjects/DONATUR/{id} | — | TC-AUTH |
| FR-102 | M03 | verification | (read model) | GET /admin/subjects/ORGANISASI/{id} | — | API |
| FR-103 | M07 | matching | checklist_results | POST /admin/matches | T-MAT-01 | TC-SM |
| FR-104 | M03 | verification | checklist_results, checklist_definitions | PUT .../checklist | — | API |
| FR-105 | M03 | verification | change_history | Semua endpoint Admin ubah data | DB §9.2 SKPL | TC-AUTH |
| FR-106 | M03 | verification | flags | POST/DELETE /admin/flags | T-MAT-06 | TC-SM |
| FR-107 | M02 | organization | cp_memberships | POST /organizations/current/invitations, /invitations/{t}/accept | T-CP-01/03 | API |
| FR-108 | M02 | organization | cp_memberships | POST .../members/{id}/deactivate | T-CP-07, T-ORG-09 | TC-SM |
| FR-109 | M06 | scoring | score_snapshots | POST /admin/candidate-runs | Matching §3 | TC-MAT-09 |
| FR-110 | M06 | scoring | aid_requests, score_snapshots, change_history | POST /admin/aid-requests/{id}/calibration | — | API |
| FR-111 | M07 | matching | matches (partial unique) | POST /admin/matches | Matching §4, §6 | TC-CON-01 |
| FR-112 | M08 | shipping | shipments | (efek T-MAT-02) | T-SHP-01 | TC-SM |
| FR-113 | M08 | shipping | shipping_quotes | Job quote.expire | T-QUO-04 | TC-SM |
| FR-114 | M15 | master-data | courier_services | /admin/master/courier-services | — | API |
| FR-115 | M12 | files | files | /files/* | DB §7 | Integration EXIF |
| FR-116 | M15 | master-data | districts | (Geocoder/pin) | Arsitektur §5 | Unit |
| FR-117 | M15 | matching | organizations, donations (lat/lng) | — | Matching §2.1 E5 | Unit haversine |
| FR-118 | M02 | organization | cp_permissions | PUT .../members/{id}/permissions | Keamanan §4 | TC-AUTH-02/04 |
| FR-119 | M02 | organization | cp_memberships | POST .../primary-transfer (CP & Admin) | Keamanan §4.2 | TC-AUTH-11 |
| FR-120 | M03 | verification | checklist_results, checklist_definitions | PUT .../checklist | Guard T-MAT-01, T-SHP-10 | TC-SM |
| FR-121 | M06 | scoring, matching | score_snapshots, candidate_entries | GET /admin/candidate-runs/{id}, /admin/score-replays | Matching §3 | TC-MAT-11 |
| FR-122 | M07 | matching | matches | (efek transisi) | T-MAT-06 | TC-SM-08 |
| FR-123 | M04 | shipping | aid_requests, donations | POST /admin/shipments/{id}/complete | SM §8.2 | TC-SM-05 |
| FR-124 | M08 | shipping | shipments | POST /admin/shipments/{id}/booking, /shipments/{id}/org-booking | T-SHP-06/07 | TC-SM-02 |
| FR-125 | M08 | shipping | shipments, shipping_quotes | POST /donor/shipments/{id}/method-change | T-QUO-06 | API |
| FR-126 | M08 | shipping | shipments | POST /shipments/{id}/cancel | T-SHP-11 | TC-SM-04 |
| FR-127 | M05 | donation | donations | Job food.expire | T-ITM-08 | TC-SM-07 |
| FR-128 | M12 | privacy | legal_holds | /admin/legal-holds* | Keamanan §9 | TC-AUD-04 |
| FR-129 | M12 | privacy | files, retention_runs | Job retention.run | Keamanan §9 | TC-AUD-05 |
| FR-130 | M13 | audit | audit_log, change_history, pseudonyms | — | Keamanan §7–8 | TC-PRIV-07, TC-AUD-03 |
| FR-131 | M01 | admin-governance | admin_*, system_bootstrap | /admin/admin-requests*, CLI bootstrap | T-ADM; Keamanan §6 | TC-AUTH-07, TC-BOOT-01..03 |
| FR-132 | M01 | identity | sessions, donor_profiles, cp_memberships | POST /me/active-role | Keamanan §3.1 | TC-AUTH |
| FR-133 | M03 | verification | flags, donor_profiles, organizations | POST /admin/suspensions | T-DON-07, T-ORG-08 | TC-SM-08 |
| FR-134 | M08 | shipping, appeal-report | shipments, reports | PUT /shipments/{id}/payment-status | Matching §8 | API |
| FR-135 | M09 | shipping | flags, notifications | Job receipt.reminder | TO-06 | Integration |
| FR-136 | M07 | semua (presenter) | — | Semua endpoint CP | Keamanan §5.1 | TC-PRIV-01..04 |
| FR-137 | M01 | identity | accounts, rate_limit_buckets | POST /auth/login | T-ACC-03/04 | Rate limit |
| FR-138 | M08 | shipping | flags | Job shipment.details-escalation | TO-05 | Integration |
| FR-139 | M02 | organization | organizations | POST /organizations/current/deactivate | T-ORG-09/10 | TC-SM |

Hasil pemeriksaan: **131 dari 131 FR** memiliki rancangan teknis. FR berprioritas Could (FR-056, FR-078) dirancang sebagai bagian dari endpoint KPI tanpa uji khusus.

## 2. Aturan bisnis → penegakan teknis

| BR | Penegakan teknis |
|---|---|
| BR-01 | Policy E1/E2 + guard pembuatan pengajuan & hibah |
| BR-02 | `org_duplicate_candidates`, trigram, partial unique keanggotaan |
| BR-03 | Validasi `best_before`, E6, job `food.expire` |
| BR-04 | Presenter `DonorMatchView`/`DonorMatchApprovedView` |
| BR-05 | `response_deadline` + job `match.expire` |
| BR-06 | Guard T-SHP-10 (bukti), T-SHP-13 (CP), T-SHP-14 (Admin) |
| BR-07 | Kunci organisasi + hitung kuota (Matching §5) |
| BR-08, BR-24 | `matches.donor_anonymous`, `CpView`, TC-PRIV |
| BR-09 | `blocked_words`, permintaan unggah ulang |
| BR-10, BR-27 | `audit_log` append-only pseudonim, logger redaksi |
| BR-11 | Tidak ada tabel/endpoint pembayaran; `payment_status` catatan |
| BR-12, BR-13 | Guard T-SHP-06/10, trigger I-3, perbandingan `numeric` |
| BR-14 | T-SHP-05/09 kembali ke MENUNGGU_RINCIAN; tidak dihitung bias |
| BR-15 | Kelas data di policy Admin; `change_history` |
| BR-16, BR-29 | Policy `+BR-29`, `admin_conflict_declarations`, CHECK `admin_requests` |
| BR-17 | Filter E4 |
| BR-18 | Evaluasi bias pada T-MAT-03 |
| BR-19 | Guard T-ORG-03 |
| BR-20 | Enum `cp_permission`, policy CP (Keamanan §4) |
| BR-21, BR-22 | Alur Metode 1/2 (Matching §7) |
| BR-23 | Guard checklist pada T-MAT-01 dan T-SHP-10 |
| BR-25 | Modul `scoring` murni, `decimal.js`, snapshot |
| BR-26 | Envelope encryption, `AKSES_DOKUMEN`, URL 5 menit |
| BR-28 | Job retensi + `legal_holds` |
| BR-30 | Penguncian field inti + T-MAT-06 |

## 3. NFR → rancangan

| NFR | Rancangan |
|---|---|
| NFR-001 | TLS/HSTS (Keamanan §5.3) |
| NFR-002 | Argon2id |
| NFR-003, NFR-030 | Policy per permintaan dari DB |
| NFR-004, NFR-034 | Berkas & audit akses |
| NFR-005, NFR-032 | Retensi, penghapusan (Keamanan §8–9) |
| NFR-006, NFR-027 | Presenter per audiens |
| NFR-007 | Ambang 5 di `/public/metrics` |
| NFR-008, NFR-031 | Audit hash chain, redaksi log |
| NFR-009 | Mesin transisi deklaratif |
| NFR-010, NFR-033 | Lock + partial unique + version |
| NFR-011 | Tanggung jawab frontend; API p95 mendukung |
| NFR-012 | Index, prefilter kandidat, uji k6 |
| NFR-013 | Idempotensi untuk draf offline |
| NFR-014, NFR-017 | Deployment & backup (Testing §6–7) |
| NFR-015, NFR-019 | Konfigurasi wilayah & parameter berversi |
| NFR-016 | Job pg-boss tiap 1 menit |
| NFR-018 | REST `/api/v1` |
| NFR-020–NFR-024 | Frontend; API mendukung (pesan Bahasa Indonesia, `text_scale`) |
| NFR-025 | Tanpa pembayaran |
| NFR-026 | `idempotency_keys` |
| NFR-028 | Rate limit & lockout |
| NFR-029 | Decimal + golden tests |

## 4. Kesiapan frontend: layar yang belum ada di Figma (isu wajib 6)

Figma tidak diubah. Layar berikut dibutuhkan alur SKPL/backend tetapi belum tersedia (SC-N01..SC-N16 dari SKPL §11.1, ditambah temuan Task 04):

| ID | Layar | Endpoint pendukung |
|---|---|---|
| SC-N01 | Registrasi & profil organisasi | `/organizations` |
| SC-N02 | Unggah bukti organisasi & CP | `/files/*`, `/organizations/current/submit` |
| SC-N03 | Kelola CP (undang, izin, alih, nonaktif) | `/organizations/current/members/*` |
| SC-N04 | Antrean & verifikasi dengan daftar periksa | `/admin/queues`, `/admin/subjects/*` |
| SC-N05 | Kurasi hibah | `/admin/subjects/HIBAH/*` |
| SC-N06 | Kandidat, penjelasan skor, cross-check | `/admin/candidate-runs`, `/admin/matches` |
| SC-N07 | Pilih metode + peringatan anonimitas | `/donor/matches/{id}/approve` |
| SC-N08 | Rincian Metode 1 (termasuk pernyataan ongkir PD-01) | `/donor/shipments/{id}/method1-details` |
| SC-N09 | Rincian Metode 2 & pemesanan | `/admin/shipments/*` |
| SC-N10 | Persetujuan ongkir & ulang | `/shipments/{id}/quotes/*` |
| SC-N11 | Laporan kendala & selisih ongkir | `/reports`, `/shipments/{id}/payment-status` |
| SC-N12 | Eskalasi Admin | `/admin/queues/eskalasi` |
| SC-N13 | Kelola Admin & persetujuan | `/admin/admin-requests` |
| SC-N14 | Legal hold & retensi | `/admin/legal-holds` |
| SC-N15 | Konfigurasi berversi | `/admin/config-versions` |
| SC-N16 | Pemilih peran aktif | `/me/active-role` |
| **SC-N17** (baru) | Terima undangan CP & lengkapi berkas | `/invitations/{token}/accept` |
| **SC-N18** (baru) | Step-up OTP Admin (bila PD-02 disetujui) | `/auth/step-up` |
| **SC-N19** (baru) | Ganti No. WA dengan OTP ke nomor baru | `/me/phone-change` |
| **SC-N20** (baru) | Hapus akun: alasan penolakan (transaksi aktif, alih CP Utama) | `/me/deletion-request` |
| **SC-N21** (baru) | Audit log & riwayat perubahan dengan pseudonim, pemeriksaan integritas (perluasan F 5A-7) | `/admin/audit-log`, `/admin/change-history` |

Layar SC-N17..SC-N21 perlu dirancang desainer; ini catatan untuk PM, bukan perubahan Figma.

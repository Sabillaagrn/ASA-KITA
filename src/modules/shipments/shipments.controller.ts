import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, RequestId } from '../../common/decorators/auth.decorator';
import type { Actor } from '../../common/request-context';
import { BookingDto, CompleteDto, DispatchDto, FailDto, FeeRevisionDto, Method1DetailsDto, Method2DetailsDto, MethodChangeDto, PaymentStatusDto, QuoteDecisionDto, QuoteRejectDto, ReasonCodeDto, ReceiptDto, ReplaceProofDto, ReuploadDto } from './shipments.dto';
import { ShipmentsService } from './shipments.service';

const SHP = '0193b7c2-0000-7000-8000-0000000000a1';
const QUO = '0193b7c2-0000-7000-8000-0000000000a2';
const UUID = new ParseUUIDPipe();

@ApiTags('09 Shipping (Pengiriman)')
@Controller()
export class ShipmentsController {
  constructor(private readonly svc: ShipmentsService) {}

  @Get('admin/shipments')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Daftar pengiriman (Admin) — opsional filter status', access: 'admin', example: [{ id: SHP, status: 'DITERIMA', method: 'METODE_2', item: { name: 'Selimut', unit: 'lembar', qtyAllocated: 20 }, organizationName: 'Posko Peduli RW 05', donorLabel: 'Donatur Anonim', updatedAt: '2026-12-15T06:00:00.000Z', createdAt: '2026-12-14T06:00:00.000Z' }] })
  adminList(@Query('status') status?: string) {
    return this.svc.adminList(status);
  }

  @Get('shipments/:id')
  @Auth()
  @ApiDoc({ summary: 'Detail pengiriman — proyeksi per audiens (Donatur / CP / Admin)', description: 'CpShipmentView TIDAK memiliki field identitas, kontak, alamat jemput, atau ID akun Donatur (FR-136); Donatur anonim tampil "Donatur Anonim". Donatur Metode 2 hanya melihat kategori + kecamatan penerima.', access: 'donatur pemilik / cp organisasi terkait / admin', requirements: ['FR-136', 'SKPL §9.3', 'SKPL §7.5'], example: { id: SHP, status: 'MENUNGGU_PERSETUJUAN_ONGKIR', displayStep: 2, displayLabel: 'Perlu persetujuan ongkir', method: 'METODE_2', item: { name: 'Selimut', unit: 'lembar', qtyAllocated: 20 }, pendingQuote: { id: QUO, amount: 25000, courierService: 'Kurir Lokal Cibiru', paymentMode: 'BAYAR_DI_TUJUAN', status: 'DIAJUKAN', deadline: '2026-12-15T08:00:00.000Z', version: 1 }, donor: { label: 'Donatur Anonim' }, version: 3 }, errors: ['NOT_FOUND'] })
  view(@CurrentActor() actor: Actor, @Param('id', UUID) id: string) {
    return this.svc.view(actor, id);
  }

  @Put('donor/shipments/:id/method1-details')
  @Auth({ role: 'DONATUR', donorVerified: false })
  @ApiDoc({ summary: 'Rincian Metode 1 (Donatur mengirim)', description: 'ANTAR_SENDIRI atau feeToOrg=false → pernyataan Donatur Rp0 dicatat, status SIAP_DIKIRIM. feeToOrg=true → wajib feeAmount > 0 + feeBreakdown + paymentMode; penawaran DIAJUKAN, menunggu persetujuan CP.', access: 'donatur pemilik', idempotent: true, requirements: ['FR-091', 'FR-093', 'T-SHP-02a', 'T-SHP-02b', 'T-QUO-01'], example: { id: SHP, status: 'MENUNGGU_PERSETUJUAN_ONGKIR', feeToOrg: true, quote: { id: QUO, amount: 20000, deadline: '2026-12-15T08:00:00.000Z', version: 1 } }, errors: ['FEE_DECLARATION_REQUIRED', 'TRANSITION_NOT_ALLOWED', 'VALIDATION_ERROR'] })
  method1(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: Method1DetailsDto, @RequestId() rid: string) {
    return this.svc.method1Details(actor, id, dto, rid);
  }

  @Post('donor/shipments/:id/method-change')
  @HttpCode(200)
  @Auth({ role: 'DONATUR', donorVerified: false })
  @ApiDoc({ summary: 'Ganti metode kirim sebelum rincian disetujui (penawaran aktif dibatalkan)', access: 'donatur pemilik', idempotent: true, requirements: ['FR-125', 'T-QUO-06'], example: { id: SHP, method: 'METODE_2', status: 'MENUNGGU_RINCIAN' }, errors: ['TRANSITION_NOT_ALLOWED', 'VALIDATION_ERROR'] })
  methodChange(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: MethodChangeDto, @RequestId() rid: string) {
    return this.svc.methodChange(actor, id, dto.method, dto.acknowledgedAnonymityWarning, rid);
  }

  @Put('admin/shipments/:id/method2-details')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Rincian Metode 2 (ASA KITA mengatur, ongkir dibayar organisasi)', description: 'estimatedFee > 0 kecuali RELAWAN; jasa tanpa dukungan bayar di tujuan wajib DIBAYAR_ORG_SAAT_PESAN (Admin memesankan).', access: 'admin (tanpa konflik)', idempotent: true, requirements: ['FR-092', 'T-SHP-03', 'T-SHP-03b', 'T-QUO-01'], example: { id: SHP, status: 'MENUNGGU_PERSETUJUAN_ONGKIR', quote: { id: QUO, amount: 25000, deadline: '2026-12-15T08:00:00.000Z', version: 1 } }, errors: ['TRANSITION_NOT_ALLOWED', 'VALIDATION_ERROR', 'CONFLICT_OF_INTEREST'] })
  method2(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: Method2DetailsDto, @RequestId() rid: string) {
    return this.svc.method2Details(actor, id, dto, rid);
  }

  @Post('shipments/:id/quotes/:quoteId/approve')
  @HttpCode(200)
  @Auth({ role: 'CP', cpPermission: 'SETUJUI_ONGKIR' })
  @ApiDoc({ summary: 'Setujui ongkir (keputusan pertama berlaku)', access: 'cp:SETUJUI_ONGKIR', idempotent: true, requirements: ['FR-094', 'T-QUO-02', 'T-SHP-04', 'T-SHP-08', 'I-3'], example: { shipmentId: SHP, quoteId: QUO, quoteStatus: 'DISETUJUI', shipmentStatus: 'SIAP_DIKIRIM' }, errors: ['ALREADY_DECIDED', 'DEADLINE_PASSED', 'VERSION_CONFLICT', 'TRANSITION_NOT_ALLOWED'] })
  approve(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Param('quoteId', UUID) quoteId: string, @Body() dto: QuoteDecisionDto, @RequestId() rid: string) {
    return this.svc.decideQuote(actor, id, quoteId, true, dto.version, undefined, rid);
  }

  @Post('shipments/:id/quotes/:quoteId/reject')
  @HttpCode(200)
  @Auth({ role: 'CP', cpPermission: 'SETUJUI_ONGKIR' })
  @ApiDoc({ summary: 'Tolak ongkir (pengiriman kembali MENUNGGU_RINCIAN)', access: 'cp:SETUJUI_ONGKIR', idempotent: true, requirements: ['FR-094', 'T-QUO-03', 'T-SHP-05', 'T-SHP-09'], example: { shipmentId: SHP, quoteId: QUO, quoteStatus: 'DITOLAK', shipmentStatus: 'MENUNGGU_RINCIAN' }, errors: ['ALREADY_DECIDED', 'DEADLINE_PASSED'] })
  reject(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Param('quoteId', UUID) quoteId: string, @Body() dto: QuoteRejectDto, @RequestId() rid: string) {
    return this.svc.decideQuote(actor, id, quoteId, false, undefined, dto.reasonCode, rid);
  }

  @Post('admin/shipments/:id/booking')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Catat pemesanan kurir oleh ASA KITA (biaya aktual > disetujui → persetujuan ulang)', description: 'Integrasi API kurir TIDAK ada di MVP (feature flag courier_booking_api=false); Admin memesan manual lalu mencatat di sini.', access: 'admin (tanpa konflik)', idempotent: true, requirements: ['FR-124', 'T-SHP-06', 'T-SHP-07', 'T-QUO-05'], example: { id: SHP, status: 'KURIR_DIPESAN', bookedBy: 'ASA_KITA', actualFee: 25000 }, errors: ['TRANSITION_NOT_ALLOWED', 'BUSINESS_RULE_VIOLATION'] })
  booking(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: BookingDto, @RequestId() rid: string) {
    return this.svc.booking(actor, id, dto, false, rid);
  }

  @Post('shipments/:id/org-booking')
  @HttpCode(200)
  @Auth({ role: 'CP', cpPermission: 'SETUJUI_ONGKIR' })
  @ApiDoc({ summary: 'Organisasi memesan kurir sendiri (hanya bila penawaran disetujui = BAYAR_DI_TUJUAN)', access: 'cp:SETUJUI_ONGKIR', idempotent: true, requirements: ['FR-124'], example: { id: SHP, status: 'KURIR_DIPESAN', bookedBy: 'ORGANISASI', actualFee: 25000 }, errors: ['FORBIDDEN', 'TRANSITION_NOT_ALLOWED'] })
  orgBooking(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: BookingDto, @RequestId() rid: string) {
    return this.svc.booking(actor, id, dto, true, rid);
  }

  @Post('shipments/:id/fee-revision')
  @HttpCode(200)
  @Auth()
  @ApiDoc({ summary: 'Revisi ongkir naik sebelum dikirim (Donatur M1 / Admin M2) → persetujuan ulang CP', access: 'donatur pemilik (M1) / admin (M2)', idempotent: true, requirements: ['FR-095', 'T-SHP-07', 'T-QUO-05', 'T-QUO-01'], example: { id: SHP, status: 'MENUNGGU_PERSETUJUAN_ULANG', quote: { id: QUO, amount: 32000, deadline: '2026-12-15T08:00:00.000Z', version: 1 } }, errors: ['TRANSITION_NOT_ALLOWED', 'VALIDATION_ERROR', 'FORBIDDEN'] })
  feeRevision(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: FeeRevisionDto, @RequestId() rid: string) {
    return this.svc.feeRevision(actor, id, dto.newAmount, dto.feeBreakdown, rid);
  }

  @Post('admin/shipments/:id/booking-cancel')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Kurir gagal jemput → kembali SIAP_DIKIRIM untuk pesan ulang', access: 'admin', idempotent: true, requirements: ['T-SHP-12b'], example: { id: SHP, status: 'SIAP_DIKIRIM' }, errors: ['TRANSITION_NOT_ALLOWED'] })
  bookingCancel(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: ReasonCodeDto, @RequestId() rid: string) {
    return this.svc.bookingCancel(actor, id, dto.reasonCode, rid);
  }

  @Post('shipments/:id/dispatch')
  @HttpCode(200)
  @Auth()
  @ApiDoc({ summary: 'Tandai dikirim (bukti kirim wajib; CK-SHP-01..04 dinilai otomatis)', access: 'donatur pemilik (M1 dari SIAP_DIKIRIM, M2 dari KURIR_DIPESAN) / admin (M2)', idempotent: true, requirements: ['FR-043', 'FR-097', 'T-SHP-10', 'I-3'], example: { id: SHP, status: 'DIKIRIM', dispatchedAt: '2026-12-15T03:00:00.000Z' }, errors: ['CHECKLIST_INCOMPLETE', 'SHIPMENT_ON_HOLD', 'TRANSITION_NOT_ALLOWED', 'BUSINESS_RULE_VIOLATION'] })
  dispatch(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: DispatchDto, @RequestId() rid: string) {
    return this.svc.dispatch(actor, id, dto.proofFileIds, dto.trackingNo, rid);
  }

  @Post('shipments/:id/cancel')
  @HttpCode(200)
  @Auth()
  @ApiDoc({ summary: 'Batalkan pengiriman sebelum dikirim (BARANG_TIDAK_TERSEDIA → hibah DITARIK)', access: 'admin / donatur pemilik sebelum KURIR_DIPESAN', idempotent: true, requirements: ['FR-126', 'T-SHP-11', 'T-MAT-07', 'T-REQ-06', 'T-ITM-06', 'T-ITM-07'], example: { id: SHP, status: 'DIBATALKAN', donationStatus: 'TERVERIFIKASI', aidRequestStatus: 'TERVERIFIKASI' }, errors: ['ALREADY_DISPATCHED', 'TRANSITION_NOT_ALLOWED', 'FORBIDDEN'] })
  cancel(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: ReasonCodeDto, @RequestId() rid: string) {
    return this.svc.cancel(actor, id, dto.reasonCode, rid);
  }

  @Post('admin/shipments/:id/fail')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Tandai pengiriman gagal', access: 'admin', idempotent: true, requirements: ['T-SHP-12', 'T-ITM-10'], example: { id: SHP, status: 'GAGAL', donationStatus: 'TERVERIFIKASI', aidRequestStatus: 'TERVERIFIKASI' }, errors: ['TRANSITION_NOT_ALLOWED'] })
  fail(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: FailDto, @RequestId() rid: string) {
    return this.svc.fail(actor, id, dto.reasonCode, dto.itemStillAvailable, rid);
  }

  @Post('shipments/:id/receipt')
  @HttpCode(201)
  @Auth({ role: 'CP', cpPermission: 'KELOLA_PENERIMAAN' })
  @ApiDoc({ summary: 'Konfirmasi terima (1–3 foto bukti, jumlah diterima ≤ alokasi)', access: 'cp:KELOLA_PENERIMAAN', status: 201, idempotent: true, requirements: ['FR-045', 'T-SHP-13'], example: { id: SHP, status: 'DITERIMA', qtyReceived: 20, receivedAt: '2026-12-15T06:00:00.000Z' }, errors: ['TRANSITION_NOT_ALLOWED', 'VALIDATION_ERROR'] })
  receipt(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: ReceiptDto, @RequestId() rid: string) {
    return this.svc.receipt(actor, id, dto, rid);
  }

  @Put('shipments/:id/payment-status')
  @Auth({ role: 'CP', cpPermission: 'KELOLA_PENERIMAAN' })
  @ApiDoc({ summary: 'Laporkan status bayar ongkir (lebih bayar → laporan SELISIH_ONGKIR otomatis)', description: 'ASA KITA tidak memproses pembayaran (di luar MVP); ini hanya pencatatan.', access: 'cp:KELOLA_PENERIMAAN', idempotent: true, requirements: ['FR-096', 'FR-134'], example: { id: SHP, paymentStatus: 'SUDAH', paidAmount: 30000, discrepancyReportId: '0193…' }, errors: ['TRANSITION_NOT_ALLOWED'] })
  payment(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: PaymentStatusDto, @RequestId() rid: string) {
    return this.svc.paymentStatus(actor, id, dto.paymentStatus, dto.paidAmount, rid);
  }

  @Post('admin/shipments/:id/complete')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Selesaikan pengiriman (CK-SHP-05) + pemenuhan pengajuan & hibah', access: 'admin (tanpa konflik)', idempotent: true, requirements: ['FR-046', 'T-SHP-14', 'T-MAT-05', 'T-REQ-08', 'T-ITM-09'], example: { id: SHP, status: 'SELESAI', aidRequest: { id: '0193…', status: 'TERPENUHI', qtyFulfilled: 20 }, donation: { id: '0193…', status: 'TERSALURKAN', qtyDistributed: 20 } }, errors: ['CHECKLIST_INCOMPLETE', 'TRANSITION_NOT_ALLOWED', 'CONFLICT_OF_INTEREST'] })
  complete(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: CompleteDto, @RequestId() rid: string) {
    return this.svc.complete(actor, id, dto.ckShp05, dto.note, rid);
  }

  @Post('admin/shipments/:id/reupload-request')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Minta unggah ulang bukti kirim/terima', access: 'admin', idempotent: true, requirements: ['FR-048'], example: { id: SHP, fileId: '0193…', requested: true }, errors: ['NOT_FOUND'] })
  reupload(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Body() dto: ReuploadDto, @RequestId() rid: string) {
    return this.svc.reuploadRequest(actor, id, dto.fileId, dto.reason, rid);
  }

  @Post('shipments/:id/proofs/:fileId/replacement')
  @HttpCode(200)
  @Auth()
  @ApiDoc({
    summary: 'Ganti bukti yang diminta unggah ulang oleh Admin',
    description: 'Hanya untuk bukti yang sedang diminta unggah ulang. Bukti terima: CP organisasi penerima (CP Utama atau izin KELOLA_PENERIMAAN). Bukti kirim: pengunggahnya (Donatur Metode 1 atau Admin Metode 2). Bukti lama tidak dihapus, hanya ditandai diganti.',
    access: 'cp:KELOLA_PENERIMAAN (bukti terima) · pengunggah (bukti kirim)', idempotent: true, requirements: ['FR-048'],
    example: { id: SHP, oldFileId: '0193…f1', newFileId: '0193…f2', kind: 'BUKTI_TERIMA', replacedAt: '2026-12-15T06:00:00.000Z' },
    errors: ['NOT_FOUND', 'TRANSITION_NOT_ALLOWED', 'PERMISSION_REQUIRED', 'VALIDATION_ERROR'],
  })
  replaceProof(@CurrentActor() actor: Actor, @Param('id', UUID) id: string, @Param('fileId', UUID) fileId: string, @Body() dto: ReplaceProofDto, @RequestId() rid: string) {
    return this.svc.replaceProof(actor, id, fileId, dto.newFileId, rid);
  }
}

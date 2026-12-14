import { AdminModule } from './admin/admin.module';
import { AidRequestsModule } from './aid-requests/aid-requests.module';
import { MasterDataModule } from './master-data/master-data.module';
import { DonationsModule } from './donations/donations.module';
import { MatchingModule } from './matching/matching.module';
import { ShipmentsModule } from './shipments/shipments.module';
import { DomainModule } from './domain/domain.module';
import { DonorsModule } from './donors/donors.module';
import { FilesModule } from './files/files.module';
import { MatchingCoreModule } from './matching/matching-core.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { VerificationModule } from './verification/verification.module';
import { NotificationsModule } from './notifications/notifications.controller';
import { AuditAdminModule } from './audit-admin/audit-admin.controller';
import { LegalHoldsModule } from './legal-holds/legal-holds.module';
import { AppealsModule } from './appeals/appeals.module';
import { ReportingModule } from './reporting/reporting.module';
import { JobsModule } from './jobs/jobs.service';

// Daftar modul fitur bisnis. Ditambah per fase implementasi.
export const FEATURE_MODULES: any[] = [DomainModule, AdminModule, DonorsModule, FilesModule, OrganizationsModule, MatchingCoreModule, VerificationModule, MasterDataModule, AidRequestsModule, DonationsModule, MatchingModule, ShipmentsModule, NotificationsModule, AuditAdminModule, LegalHoldsModule, AppealsModule, ReportingModule, JobsModule];

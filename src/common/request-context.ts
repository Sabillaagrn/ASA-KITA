import type { Request } from 'express';
import type { AccountType, ActiveRole, AdminPermission, CpPermission, CpRole, CpStatus, DonorVerificationStatus, OrgStatus } from '../database/db.types';

export interface ActorMembership {
  id: string;
  organizationId: string;
  organizationStatus: OrgStatus;
  role: CpRole;
  status: CpStatus;
  permissions: CpPermission[];
}

export interface Actor {
  accountId: string;
  accountType: AccountType;
  sessionId: string;
  activeRole: ActiveRole | null;
  roles: ActiveRole[];
  donor: { status: DonorVerificationStatus; isAnonymous: boolean; displayName: string | null } | null;
  membership: ActorMembership | null;
  admin: { permissions: AdminPermission[] } | null;
  stepUpAt: Date | null;
  stepUpSatisfied: boolean;
  authVia: 'bearer' | 'cookie';
}

export interface AppRequest extends Request {
  requestId: string;
  actor?: Actor;
  startedAt: number;
}

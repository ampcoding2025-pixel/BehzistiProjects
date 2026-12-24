export type SsoTokenResponse = {
  access_token: string;
  id_token?: string;
  scope?: string;
  token_type?: string;
  expires_in?: number;
};

export type SsoUserInfo = {
  id?: string;
  mobile?: string;
  nationalCode?: string;
  firstName?: string;
  lastName?: string;
  fatherName?: string;
  gender?: string;
  birthDate?: string;
  personalCode?: string;
  email?: string;
  userName?: string;
  OrganizationAreaCharts?: string[];
  [key: string]: unknown;
};

export type AuthUser = {
  id: string;
  userName?: string;
  nationalCode?: string;
  firstName?: string;
  lastName?: string;
  displayName: string;
  mobile?: string;
  email?: string;
  personalCode?: string;
  organizationAreaCharts?: string[];
  loginMethod: "sso" | "local";
  loggedInAt: string;
};

export type AuthSessionRecord = {
  sessionId: string;
  user: AuthUser;
  accessTokenExpiresAt?: string;
  createdAt: string;
  updatedAt: string;
};

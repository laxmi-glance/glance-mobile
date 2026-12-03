import { apiClient } from "../config/api";

export type CompanyProfile = {
  id?: string;
  name?: string | null;
  logo?: string | null;
  logo_url?: string | null;
  /** False when the company switched approval off for purchase documents (they stay drafts). */
  purchase_approval_enabled?: boolean;
  sales_approval_enabled?: boolean;
  /** Books currency; blank means the jurisdiction default. */
  base_currency?: string | null;
};

class CompanyService {
  async getCurrent(): Promise<CompanyProfile | null> {
    try {
      const { data } = await apiClient.get<CompanyProfile>("/company/");
      return data;
    } catch {
      return null;
    }
  }
}

export default new CompanyService();

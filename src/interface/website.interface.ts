import { Types } from 'mongoose';

export interface IWebsitePage {
  id: string;
  name: string;
  slug: string;
  html: string;
  design?: unknown;
  hidden: boolean;
  locked: boolean;
  order: number;
}

export interface IWebsite {
  businessId: Types.ObjectId;
  templateId: string;
  businessSlug: string;
  websiteSlug: string;
  name: string;
  mode: 'single' | 'multiple';
  pages: IWebsitePage[];
  globalHeader: { enabled: boolean; businessName: string; logoUrl: string };
  globalFooter: { enabled: boolean; text: string };
  status: 'draft' | 'published';
  createdAt?: Date;
  updatedAt?: Date;
}

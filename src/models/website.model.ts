import { Schema, model } from 'mongoose';
import { IWebsite } from '../interface/website.interface.js';

const websitePageSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 100 },
    html: { type: String, default: '' },
    design: { type: Schema.Types.Mixed, default: null },
    hidden: { type: Boolean, default: false },
    locked: { type: Boolean, default: false },
    order: { type: Number, default: 0 }
  },
  { _id: false }
);

const schema = new Schema<IWebsite>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    templateId: { type: String, required: true, trim: true },
    businessSlug: { type: String, required: true, lowercase: true, trim: true, index: true },
    websiteSlug: { type: String, required: true, lowercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    mode: { type: String, enum: ['single', 'multiple'], default: 'multiple' },
    pages: { type: [websitePageSchema], default: [] },
    globalHeader: {
      enabled: { type: Boolean, default: true },
      businessName: { type: String, default: '' },
      logoUrl: { type: String, default: '' }
    },
    globalFooter: {
      enabled: { type: Boolean, default: true },
      text: { type: String, default: '' }
    },
    status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true }
  },
  { timestamps: true }
);

schema.index({ businessId:  1, templateId: 1 }, { unique: true });
schema.index({ websiteSlug: 1 }, { unique: true });

export const Website = model<IWebsite>('Website', schema);

import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { Page } from '../models/page.model.js';
import { Website } from '../models/website.model.js';
import { Business } from '../models/business.model.js';
import { Template } from '../models/template.model.js';
import { isValidObjectId } from 'mongoose';
import { normalizeLegacyDesign, serializeDocument } from '../utils/serialize.js';

const router = Router();


const cleanSlug = (value: unknown): string => String(value ?? '')
  .trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);

// Public website HTML is rendered without scripts. Strip executable markup and event handlers
// before it is returned to anonymous visitors.
const safePublicHtml = (value: unknown): string => String(value ?? '')
  .replace(/<\s*(script|iframe|object|embed|applet|base|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
  .replace(/<\s*(script|iframe|object|embed|applet|base|form)\b[^>]*\/?>/gi, '')
  .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  .replace(/\s+(srcdoc|formaction)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  .replace(/(href|src|xlink:href)\s*=\s*(["'])\s*javascript:[\s\S]*?\2/gi, '$1="#"');

router.get('/public/website/:websiteSlug', async (req, res, next) => {
  try {
    const websiteSlug = cleanSlug(req.params.websiteSlug);
    const website = await Website.findOne({ websiteSlug, status: 'published' }).lean();
    if (!website) return res.status(404).json({ message: 'Published website not found.' });
    const pages = [...(website as any).pages]
      .filter((page: any) => !page.hidden)
      .sort((a: any, b: any) => Number(a.order || 0) - Number(b.order || 0))
      .map((page: any) => ({ id: String(page.id), name: String(page.name), slug: String(page.slug), html: safePublicHtml(page.html), order: Number(page.order || 0) }));
    return res.json({
      id: String((website as any)._id),
      name: (website as any).name,
      mode: (website as any).mode,
      businessSlug: (website as any).businessSlug,
      websiteSlug: (website as any).websiteSlug,
      pages,
      globalHeader: (website as any).globalHeader,
      globalFooter: (website as any).globalFooter
    });
  } catch (e) { return next(e); }
});

router.get('/public/:slug', async (req, res, next) => {
  try {
    const item = await Page.findOne({ slug: req.params.slug, status: 'published' }).lean();
    if (!item) return res.status(404).json({ message: 'Page not found.' });
    return res.json(serializeDocument(item as any));
  } catch (e) { return next(e); }
});

router.use(requireAuth);

router.get('/website/:templateId', async (req, res, next) => {
  try {
    const filter: any = { templateId: String(req.params.templateId || '') };
    if (req.auth!.role !== 'admin') {
      if (!req.auth!.businessId) return res.status(400).json({ message: 'No business is linked to this account.' });
      filter.businessId = req.auth!.businessId;
    }
    const website = await Website.findOne(filter).select('status websiteSlug businessSlug updatedAt').lean();
    if (!website) return res.status(404).json({ message: 'Website not found.' });
    return res.json({ status: (website as any).status, websiteSlug: (website as any).websiteSlug, businessSlug: (website as any).businessSlug, updatedAt: (website as any).updatedAt });
  } catch (e) { return next(e); }
});

router.put('/website/:templateId', async (req, res, next) => {
  try {
    const templateId = String(req.params.templateId || '').trim();
    if (!templateId || templateId.length > 100) return res.status(400).json({ message: 'Invalid template id.' });

    let businessId = String(req.auth!.businessId || '');
    if (req.auth!.role === 'admin') {
      if (req.body?.businessId && isValidObjectId(String(req.body.businessId))) {
        businessId = String(req.body.businessId);
      } else if (!isValidObjectId(businessId)) {
        const adminTemplate = await Template.findById(templateId).select('businessId').lean();
        businessId = String((adminTemplate as any)?.businessId || '');
      }
    }
    if (!isValidObjectId(businessId)) return res.status(400).json({ message: 'A valid business is required for this template.' });

    const business = await Business.findById(businessId).lean();
    if (!business) return res.status(404).json({ message: 'Business not found.' });

    if (req.auth!.role !== 'admin') {
      const ownedTemplate = await Template.findOne({ _id: templateId, accountId: req.auth!.accountId }).select('businessId').lean();
      if (!ownedTemplate) return res.status(403).json({ message: 'You do not have permission to edit this website.' });
      const templateBusinessId = String((ownedTemplate as any).businessId || '');
      if (templateBusinessId && templateBusinessId !== businessId) {
        return res.status(403).json({ message: 'This template belongs to another business.' });
      }
    }

    const rawPages = Array.isArray(req.body?.pages) ? req.body.pages : [];
    if (!rawPages.length || rawPages.length > 100) return res.status(400).json({ message: 'A website must contain between 1 and 100 pages.' });
    const seen = new Set<string>();
    const pages = rawPages.map((page: any, index: number) => {
      const name = (String(page?.name || '').trim() || 'Untitled Page').slice(0, 100);
      const slug = cleanSlug(page?.slug || name);
      if (!slug || seen.has(slug)) throw new Error('Page names must produce unique, valid URLs.');
      seen.add(slug);
      return {
        id: String(page?.id || `page-${index + 1}`).slice(0, 100),
        name,
        slug,
        html: String(page?.html || '').slice(0, 2_000_000),
        design: page?.design ?? null,
        hidden: Boolean(page?.hidden),
        locked: Boolean(page?.locked),
        order: index
      };
    });

    const payload = {
      businessId,
      templateId,
      businessSlug: cleanSlug((business as any).slug),
      websiteSlug: cleanSlug((business as any).slug),
      name: String(req.body?.name || 'My Website').trim().slice(0, 120),
      mode: req.body?.mode === 'single' ? 'single' : 'multiple',
      pages: req.body?.mode === 'single' ? pages.slice(0, 1) : pages,
      globalHeader: {
        enabled: req.body?.globalHeader?.enabled !== false,
        businessName: String(req.body?.globalHeader?.businessName || (business as any).name || '').slice(0, 160),
        logoUrl: String(req.body?.globalHeader?.logoUrl || '').slice(0, 2048)
      },
      globalFooter: {
        enabled: req.body?.globalFooter?.enabled !== false,
        text: String(req.body?.globalFooter?.text || '').slice(0, 2000)
      }
    };

    const filter: any = { businessId };
    const website = await Website.findOneAndUpdate(filter, { $set: payload }, {
      new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true
    }).lean();
    return res.json({ ...website, id: String((website as any)._id) });
  } catch (e: any) {
    if (e?.message?.includes('unique, valid')) return res.status(400).json({ message: e.message });
    return next(e);
  }
});

router.post('/website/:templateId/publish', async (req, res, next) => {
  try {
    const templateId = String(req.params.templateId || '').trim();
    const filter: any = { templateId };
    if (req.auth!.role !== 'admin') {
      if (!req.auth!.businessId) return res.status(400).json({ message: 'No business is linked to this account.' });
      filter.businessId = req.auth!.businessId;
    }
    const website = await Website.findOneAndUpdate(filter, { $set: { status: 'published' } }, { new: true, runValidators: true }).lean();
    if (!website) return res.status(404).json({ message: 'Save the website before publishing it.' });
    return res.json({ ok: true, websiteSlug: (website as any).websiteSlug, businessSlug: (website as any).businessSlug, status: 'published' });
  } catch (e) { return next(e); }
});

router.post('/website/:templateId/unpublish', async (req, res, next) => {
  try {
    const filter: any = { templateId: String(req.params.templateId || '') };
    if (req.auth!.role !== 'admin') {
      if (!req.auth!.businessId) return res.status(400).json({ message: 'No business is linked to this account.' });
      filter.businessId = req.auth!.businessId;
    }
    const website = await Website.findOneAndUpdate(filter, { $set: { status: 'draft' } }, { new: true }).lean();
    if (!website) return res.status(404).json({ message: 'Website not found.' });
    return res.json({ ok: true, status: 'draft' });
  } catch (e) { return next(e); }
});

router.get('/', async (req, res, next) => {
  try {
    const filter = req.auth!.role === 'admin' ? {} : { businessId: req.auth!.businessId };
    return res.json((await Page.find(filter).sort({ updatedAt: -1 }).lean()).map(serializeDocument));
  } catch (e) { return next(e); }
});
router.post('/', async (req, res, next) => {
  try {
    if (!req.auth!.businessId) return res.status(400).json({ message: 'No business is linked to this account.' });
    const item = await Page.create({ ...req.body, design: normalizeLegacyDesign(req.body?.design), businessId: req.auth!.businessId });
    return res.status(201).json(serializeDocument(item.toObject() as any));
  } catch (e) { return next(e); }
});
router.put('/:id', async (req, res, next) => {
  try {
    const filter: any = { _id: req.params.id };
    if (req.auth!.role !== 'admin') filter.businessId = req.auth!.businessId;
    const allowed: Record<string, unknown> = {};
    for (const key of ['name', 'slug', 'description', 'html', 'status', 'templateId']) {
      if (Object.prototype.hasOwnProperty.call(req.body || {}, key)) allowed[key] = req.body[key];
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'design')) {
      allowed.design = normalizeLegacyDesign(req.body.design);
    }
    const item = await Page.findOneAndUpdate(filter, { $set: allowed }, { new: true, runValidators: true }).lean();
    if (!item) return res.status(404).json({ message: 'Page not found.' });
    return res.json(serializeDocument(item as any));
  } catch (e) { return next(e); }
});
export default router;

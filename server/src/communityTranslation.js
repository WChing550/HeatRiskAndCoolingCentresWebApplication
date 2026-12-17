// Reuses the existing admin translation service, but only for published reports.
import { createHash } from 'node:crypto';

const LANGUAGES = new Set(['en', 'ms', 'zh-CN']);
const CACHE_TTL = 24 * 60 * 60 * 1000;
const CACHE_LIMIT = 500;
const MAX_CONCURRENT = 8;

export function registerCommunityTranslation(app, { auth, ar, pool, rateLimit, translateToEnglish }) {
  const cache = new Map();
  const pending = new Map();
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 12,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many translation requests. Please try again in a minute.' }
  });

  app.post('/api/reports/:id/translate', auth, limiter, ar(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = req.params.id;
    const { language = 'auto', targetLanguage = 'en' } = req.body || {};
    if (!/^[1-9][0-9]{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) {
      return res.status(400).json({ error: 'Invalid report ID.' });
    }
    if (!(language === 'auto' || LANGUAGES.has(language)) || !LANGUAGES.has(targetLanguage)) {
      return res.status(400).json({ error: 'Please select a supported language.' });
    }
    // Same eligibility rules as the existing community feed.
    const result = await pool.query(`
      SELECT r.description FROM user_reports r JOIN users u ON u.id = r.user_id
      WHERE r.id = $1 AND r.publication_status = 'published'
        AND (r.ai_relevance IN ('relevant','partially_relevant') OR r.admin_review_override = TRUE)
    `, [id]);
    if (!result.rowCount) return res.status(404).json({ error: 'This report is no longer available.' });

    const description = result.rows[0].description;
    if (typeof description !== 'string' || !description.trim()) {
      return res.status(422).json({ error: 'No description is available to translate.' });
    }
    const key = createHash('sha256').update(JSON.stringify([id, description, language, targetLanguage])).digest('hex');
    const saved = cache.get(key);
    if (saved && Date.now() < saved.expires) return res.json(saved.value);
    cache.delete(key);
    try {
      let task = pending.get(key);
      if (!task) {
        if (pending.size >= MAX_CONCURRENT) {
          return res.status(503).json({ error: 'Translation is busy. Please try again shortly.' });
        }
        task = Promise.resolve().then(() => translateToEnglish(description, language === 'auto' ? undefined : language, targetLanguage))
          .then(value => {
            if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
            cache.set(key, { value, expires: Date.now() + CACHE_TTL });
            return value;
          }).finally(() => pending.delete(key));
        pending.set(key, task);
      }
      return res.json(await task);
    } catch (error) {
      if (error?.message?.startsWith('Unable to detect language')) {
        return res.status(422).json({ error: 'Unable to detect the original language. Please select it manually.' });
      }
      return res.status(503).json({ error: 'Translation is temporarily unavailable. Please try again later.' });
    }
  }));
}

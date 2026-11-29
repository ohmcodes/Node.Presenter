// Template catalogue for the gallery (themes, backgrounds, layouts, temp slides, text styles, graphics, fonts, demos).
import { Router } from 'express';
import { listTemplates } from '../functions/templates.js';

export const router = Router();
router.get('/api/templates', (req, res) => { res.set('Cache-Control', 'public, max-age=300'); res.json(listTemplates()); });

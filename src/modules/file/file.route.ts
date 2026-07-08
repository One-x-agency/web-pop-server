import { Router } from 'express';
import withDatabase from '@/shared/utilities/with-database.js';
import { Controller as uploadFile } from '@/modules/file/controllers/upload-file.js';
import { Controller as uploadMultipleFiles } from '@/modules/file/controllers/upload-multiple-files.js';
import env from '@/shared/configs/env.js';
import express from 'express';
import fileUpload from '@/shared/middlewares/multer/file-upload.js';
import { authMiddleware } from '@/middlewares/auth.middleware.js';

const router = Router();

router.route('/upload').post(authMiddleware, fileUpload.single('file'), withDatabase(uploadFile));

router.route('/upload-multiple').post(authMiddleware, fileUpload.array('files'), withDatabase(uploadMultipleFiles));

// Static file serving stays public: icons are fetched by <img> tags and the
// FCM notification renderer, which cannot send Authorization headers.
router.use('/', express.static(env.FILE_STORAGE_PATH));

export default router;

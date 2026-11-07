import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { ApiError, assertSupabaseConfigured, throwSupabaseError } from '../lib/errors.js';
import { createAdminClient } from '../lib/supabase.js';
import { authorizeWorkspaceUpdate, managerCanSeeProject, scopeWorkspaceForMember } from '../lib/workspace.js';
import { requireWorkspace } from '../middleware/auth.js';
import { readWorkspace } from './workspace.js';

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const uploadSchema = z.object({
  name: z.string().trim().min(1).max(255),
  type: z.string().trim().min(1).max(120),
  size: z.number().int().positive().max(MAX_FILE_SIZE),
});
const allowedTypes = new Set(['application/pdf', 'text/plain', 'image/png', 'image/jpeg', 'image/webp', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
const storageUrl = (base, path) => {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const suffix = path.replace(/^\/storage\/v1/, '');
  return `${base}/storage/v1${suffix.startsWith('/') ? suffix : `/${suffix}`}`;
};

function canAccessTask(member, state, task) {
  if (member.role === 'Admin' || member.role === 'CEO') return true;
  if (member.role === 'Employee') return Number(task.a) === member.legacy_id;
  const project = state.projects.find((row) => Number(row.id) === Number(task.pr));
  return Number(task.a) === member.legacy_id || managerCanSeeProject(member, state, project);
}

export function attachmentRouter(config) {
  const router = Router();
  router.use(...requireWorkspace(config));

  router.post('/tasks/:taskId/attachments', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const taskId = z.coerce.number().int().positive().parse(req.params.taskId);
      const input = uploadSchema.parse(req.body);
      if (!allowedTypes.has(input.type)) throw new ApiError(422, 'FILE_TYPE_NOT_ALLOWED', 'This file type is not supported.');
      const state = (await readWorkspace(createAdminClient(config), req.member.workspace_id)).state;
      const task = state.tasks.find((row) => Number(row.id) === taskId);
      if (!task) throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      if (!canAccessTask(req.member, state, task)) throw new ApiError(403, 'FORBIDDEN', 'You cannot attach files to this task.');
      if (req.member.role === 'CEO') throw new ApiError(403, 'FORBIDDEN', 'CEOs can download task files but cannot add new files.');
      const safeName = [...input.name].map((character) => {
        const code = character.charCodeAt(0);
        return character === '/' || character === '\\' || code < 32 || code === 127 ? '_' : character;
      }).join('').slice(0, 180);
      const path = `${req.member.workspace_id}/${taskId}/${randomUUID()}-${safeName}`;
      const admin = createAdminClient(config);
      const { data: signed, error: signedError } = await admin.storage.from(config.storageBucket).createSignedUploadUrl(path);
      if (signedError || !signed) throwSupabaseError(signedError || new Error('Signed upload could not be created.'), 'Could not prepare this file upload.');
      const { data: attachment, error: insertError } = await admin.from('task_attachments').insert({
        workspace_id: req.member.workspace_id,
        task_legacy_id: taskId,
        uploaded_by: req.user.id,
        storage_path: path,
        file_name: safeName,
        content_type: input.type,
        byte_size: input.size,
      }).select('id').single();
      if (insertError) throwSupabaseError(insertError, 'Could not create the attachment record.');
      const url = storageUrl(config.supabaseUrl, signed.signedUrl);
      return res.status(201).json({ id: attachment.id, url, path, token: signed.token, expiresIn: signed.expiresIn || 7200 });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Check the task ID and file name, type, and size. Files must be 20 MB or smaller.', error.flatten().fieldErrors));
      return next(error);
    }
  });

  router.post('/tasks/:taskId/attachments/:attachmentId/complete', async (req, res, next) => {
    try {
      const taskId = z.coerce.number().int().positive().parse(req.params.taskId);
      const attachmentId = z.string().uuid().parse(req.params.attachmentId);
      const admin = createAdminClient(config);
      const { data: attachment, error: attachmentError } = await admin.from('task_attachments')
        .select('id, workspace_id, task_legacy_id, storage_path, file_name, content_type, byte_size, uploaded_by')
        .eq('id', attachmentId).eq('workspace_id', req.member.workspace_id).single();
      if (attachmentError || !attachment) throw new ApiError(404, 'NOT_FOUND', 'Upload record not found.');
      if (attachment.task_legacy_id !== taskId) throw new ApiError(404, 'NOT_FOUND', 'Upload record not found.');
      if (attachment.uploaded_by !== req.user.id) throw new ApiError(403, 'FORBIDDEN', 'Only the member who uploaded this file can complete the upload.');
      const current = await readWorkspace(admin, req.member.workspace_id);
      const state = current.state;
      const task = state.tasks.find((row) => Number(row.id) === taskId);
      if (!task) throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      if (!canAccessTask(req.member, state, task)) throw new ApiError(403, 'FORBIDDEN', 'You cannot attach files to this task.');
      if (req.member.role === 'CEO') throw new ApiError(403, 'FORBIDDEN', 'CEOs can download task files but cannot add new files.');
      const folder = attachment.storage_path.split('/').slice(0, 2).join('/');
      const fileName = attachment.storage_path.split('/').at(-1);
      const { data: files, error: fileError } = await admin.storage.from(config.storageBucket).list(folder, { search: fileName, limit: 10 });
      if (fileError) throwSupabaseError(fileError, 'Could not verify the uploaded file.');
      const uploadedFile = files?.find((file) => file.name === fileName);
      if (!uploadedFile) throw new ApiError(422, 'UPLOAD_NOT_FOUND', 'The file upload did not finish. Try again.');
      const actualSize = Number(uploadedFile.metadata?.size);
      const actualType = uploadedFile.metadata?.mimetype;
      if (!Number.isSafeInteger(actualSize) || actualSize !== Number(attachment.byte_size) || actualSize > MAX_FILE_SIZE) {
        throw new ApiError(422, 'UPLOAD_SIZE_MISMATCH', 'The uploaded file size does not match. Upload the file again.');
      }
      if (actualType && (!allowedTypes.has(actualType) || actualType !== attachment.content_type)) {
        throw new ApiError(422, 'UPLOAD_TYPE_MISMATCH', 'The uploaded file type does not match. Upload the file again.');
      }
      const fileView = {
        id: attachment.id,
        name: attachment.file_name,
        n: attachment.file_name,
        type: attachment.content_type,
        k: attachment.content_type,
        size: attachment.byte_size,
        w: `${Math.ceil(attachment.byte_size / 1024)} KB`,
        storagePath: attachment.storage_path,
        uploadedBy: req.member.legacy_id,
        u: req.member.display_name,
      };
      task.att = [...(task.att || []).filter((item) => item.id !== fileView.id), fileView];
      const authorized = authorizeWorkspaceUpdate(current.state, state, req.member);
      const { data: saved, error: saveError } = await admin.rpc('finalize_task_attachment', {
        p_workspace_id: req.member.workspace_id,
        p_actor_id: req.user.id,
        p_expected_version: Number(current.state.tasks.find((row) => Number(row.id) === taskId)._version),
        p_task_payload: authorized.tasks.find((row) => Number(row.id) === taskId),
        p_attachment_id: attachment.id,
        p_task_legacy_id: taskId,
      });
      if (saveError) throwSupabaseError(saveError, 'The file is uploaded, but the task changed before it could be linked. Reload the task and try again.');
      const updated = await readWorkspace(admin, req.member.workspace_id);
      updated.state = scopeWorkspaceForMember(updated.state, req.member);
      return res.json({ ...updated, member: updated.state.users.find((user) => Number(user.id) === req.member.legacy_id), attachment: fileView, version: Number(saved?.[0]?.version), revision: Number(saved?.[0]?.revision) });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid task or attachment ID.'));
      return next(error);
    }
  });

  router.get('/tasks/:taskId/attachments/:attachmentId/download', async (req, res, next) => {
    try {
      const taskId = z.coerce.number().int().positive().parse(req.params.taskId);
      const attachmentId = z.string().uuid().parse(req.params.attachmentId);
      const state = (await readWorkspace(createAdminClient(config), req.member.workspace_id)).state;
      const task = state.tasks.find((row) => Number(row.id) === taskId);
      if (!task || !canAccessTask(req.member, state, task)) throw new ApiError(404, 'NOT_FOUND', 'Attachment not found.');
      const admin = createAdminClient(config);
      const { data: attachment, error } = await admin.from('task_attachments').select('storage_path, file_name, status')
        .eq('id', attachmentId).eq('workspace_id', req.member.workspace_id).eq('task_legacy_id', taskId).eq('status', 'ready').single();
      if (error || !attachment) throw new ApiError(404, 'NOT_FOUND', 'Attachment not found.');
      const { data: signed, error: signedError } = await admin.storage.from(config.storageBucket)
        .createSignedUrl(attachment.storage_path, 60, { download: attachment.file_name });
      if (signedError || !signed) throwSupabaseError(signedError || new Error('Download URL unavailable.'), 'Could not prepare the file download.');
      return res.json({ url: storageUrl(config.supabaseUrl, signed.signedUrl) });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid task or attachment ID.'));
      return next(error);
    }
  });

  return router;
}

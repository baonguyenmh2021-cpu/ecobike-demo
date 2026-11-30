import { requestJson } from '../../services/http-client';

export interface FeedbackRow {
  id: string; code: string; type: string; status: string;
  createdAt: string; dueAt: string; orderCode: string | null;
  handledBy: string | null;
}
export interface FeedbackDetail extends FeedbackRow {
  resolvedAt: string | null; content: string;
  messages: Array<{ id: string; actorId: string | null; text: string; at: string }>;
}
export const listFeedback = (page: number, status: string) => {
  const query = new URLSearchParams({ page: String(page) });
  if (status) query.set('status', status);
  return requestJson<{ page: number; pageSize: number; total: number;
    feedback: FeedbackRow[] }>(`/staff/feedback?${query}`);
};
export const getFeedback = (id: string) =>
  requestJson<FeedbackDetail>(`/staff/feedback/${encodeURIComponent(id)}`);
export const listAssignees = () => requestJson<{ employees: Array<{ id: string;
  code: string; username: string; department: string | null }> }>('/staff/feedback/assignees');
const post = (id: string, action: string, body: object, csrf: string) =>
  requestJson<{ status: string }>(`/staff/feedback/${encodeURIComponent(id)}/${action}`,
    { method: 'POST', headers: { 'X-CSRF-Token': csrf }, body: JSON.stringify(body) });
export const assignFeedback = (id: string, employeeId: string, csrf: string) =>
  post(id, 'assign', { employeeId }, csrf);
export const replyFeedback = (id: string, message: string, csrf: string) =>
  post(id, 'messages', { message }, csrf);
export const resolveFeedback = (id: string, outcome: string, csrf: string) =>
  post(id, 'resolve', { outcome }, csrf);

import { ExecutionHistoryListItem } from '@/features/execution-history/types';

export const executionHistoryMock: ExecutionHistoryListItem[] = [
  { id: '1', runName: 'Daily Regression - Morning', environment: 'Staging', startTime: '2024-03-20 09:00', duration: '12m 34s', total: 45, pass: 42, fail: 2, pending: 1, status: 'completed', batchStatus: 'completed', results: { passed: 42, failed: 2, pending: 1, running: 0, error: 0, skipped: 0, cancelled: 0 } },
  { id: '2', runName: 'Smoke Test - Build #234', environment: 'Production', startTime: '2024-03-19 18:30', duration: '5m 12s', total: 15, pass: 15, fail: 0, pending: 0, status: 'completed', batchStatus: 'completed', results: { passed: 15, failed: 0, pending: 0, running: 0, error: 0, skipped: 0, cancelled: 0 } },
  { id: '3', runName: 'Feature Test - Checkout', environment: 'QA', startTime: '2024-03-19 14:20', duration: '8m 45s', total: 23, pass: 20, fail: 3, pending: 0, status: 'completed', batchStatus: 'completed_with_failures', results: { passed: 20, failed: 3, pending: 0, running: 0, error: 0, skipped: 0, cancelled: 0 } },
  { id: '4', runName: 'Manual Run - Selected Tests', environment: 'Staging', startTime: '2024-03-20 14:30', duration: 'Running...', total: 8, pass: 5, fail: 1, pending: 2, status: 'running', batchStatus: 'running', results: { passed: 5, failed: 1, pending: 2, running: 1, error: 0, skipped: 0, cancelled: 0 } },
  { id: '5', runName: 'Checkout Verification - Afternoon', environment: 'Staging', startTime: '2024-03-20 16:00', duration: '6m 05s', total: 18, pass: 17, fail: 1, pending: 0, status: 'completed', batchStatus: 'completed_with_failures', results: { passed: 17, failed: 1, pending: 0, running: 0, error: 0, skipped: 0, cancelled: 0 } },
];

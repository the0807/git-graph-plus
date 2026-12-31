import { ForgeError } from '../../pipelines/http';
import type { ForgeErrorKind } from '../../pipelines/types';
import { logWarning } from '../../utils/log';
import { connectPipelines } from '../connect-pipelines';
import type { MessageHandlers } from './context';

/** Why a request failed, for the view that waits for its answer. */
function failureOf(err: unknown): ForgeErrorKind {
  if (err instanceof ForgeError) return err.kind;
  logWarning('reading a pipeline failed', err);
  return 'failed';
}

/** CI pipelines: the list, one run's jobs and logs, running again and canceling. */
export const pipelinesHandlers = {
  getPipelines: async (ctx, message) => {
    const { remote, more, hash } = message.payload;
    await ctx.pipelines.load({ remote, more, hash });
  },

  findPipelines: async (ctx, message) => {
    const { requestId, remote, filter, more } = message.payload;
    ctx.post({ type: 'foundPipelines', payload: { requestId, ...await ctx.pipelines.search(remote, filter, more) } });
  },

  getCommitPipelines: async (ctx, message) => {
    await ctx.pipelines.findRuns(message.payload.remote, message.payload.hashes);
  },

  getBranchRequests: async (ctx, message) => {
    await ctx.pullRequests.find(message.payload.branches);
  },

  setPipelinesInView: (ctx, message) => {
    ctx.pipelines.setInView(message.payload.inView === true);
  },

  getPipelineJobs: async (ctx, message) => {
    const { requestId, remote, runId, attempt } = message.payload;
    const answer = await ctx.pipelines.jobs(remote, runId, attempt).then(jobs => ({ jobs }), (err: unknown) => ({ jobs: [], failed: failureOf(err) }));
    ctx.post({ type: 'pipelineJobs', payload: { requestId, ...answer } });
  },

  getRunAttempts: async (ctx, message) => {
    const { requestId, remote, runId, latest } = message.payload;
    const answer = await ctx.pipelines.attempts(remote, runId, latest).then(attempts => ({ attempts }), (err: unknown) => ({ attempts: [], failed: failureOf(err) }));
    ctx.post({ type: 'runAttempts', payload: { requestId, ...answer } });
  },

  getJobLog: async (ctx, message) => {
    const { requestId, remote, jobId } = message.payload;
    const answer = await ctx.pipelines.log(remote, jobId).then(log => ({ log }), (err: unknown) => ({ log: null, failed: failureOf(err) }));
    ctx.post({ type: 'jobLog', payload: { requestId, ...answer } });
  },

  rerunPipeline: async (ctx, message) => {
    const { remote, runId, scope } = message.payload;
    await ctx.pipelines.rerun(remote, runId, scope);
    ctx.postOperationComplete('rerunPipeline');
  },

  cancelPipeline: async (ctx, message) => {
    await ctx.pipelines.cancel(message.payload.remote, message.payload.runId);
    ctx.postOperationComplete('cancelPipeline');
  },

  changeJob: async (ctx, message) => {
    const { remote, runId, jobId, action } = message.payload;
    await ctx.pipelines.changeJob(remote, runId, jobId, action);
    ctx.postOperationComplete('changeJob');
  },

  connectPipelines: async (ctx, message) => {
    await connectPipelines(ctx, message.payload.how);
  },
} satisfies MessageHandlers;

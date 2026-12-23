import { withAuth } from '../_lib/withAuth.js';

export const GET = withAuth(async (_req, { user, db }) => {
  const { data, error } = await db
    .from('user_profiles')
    .select('exam_code, subject_ids, target_exam_date, target_score, onboarding_complete')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) {
    return new Response(
      JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load profile.' } }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  return new Response(
    JSON.stringify({
      userId: user.id,
      onboardingComplete: Boolean(data?.onboarding_complete),
      profile: data ?? null,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});

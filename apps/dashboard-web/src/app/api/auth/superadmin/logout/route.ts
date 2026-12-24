import { NextRequest, NextResponse } from 'next/server';

import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';

export async function POST(request: NextRequest) {
  try {
    const mutationFailure = enforceBrowserMutationProtection(request);
    if (mutationFailure) return mutationFailure;

    const response = NextResponse.json({
      message: 'Logout successful'
    });

    // Clear the token cookie
    response.cookies.delete('superadmin_token');

    return response;

  } catch (error) {
    console.error('Logout error:', error);
    return NextResponse.json(
      { message: 'Internal server error' },
      { status: 500 }
    );
  }
}

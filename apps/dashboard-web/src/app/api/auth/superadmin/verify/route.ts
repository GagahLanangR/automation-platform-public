import { NextRequest, NextResponse } from 'next/server';

import { verifySuperAdminToken } from '@/lib/superadmin-auth';

export async function POST(request: NextRequest) {
  try {
    const { token } = await request.json();

    if (!token) {
      return NextResponse.json(
        { message: 'Token is required' },
        { status: 400 }
      );
    }

    const verification = await verifySuperAdminToken(token);

    if (!verification.ok) {
      return NextResponse.json(
        { message: verification.message },
        { status: verification.status }
      );
    }

    return NextResponse.json({
      message: 'Token is valid',
      user: {
        username: verification.payload.username,
        role: verification.payload.role,
      },
    });
  } catch (error) {
    console.error('Token verification error:', error);
    return NextResponse.json(
      { message: 'Internal server error' },
      { status: 500 }
    );
  }
}

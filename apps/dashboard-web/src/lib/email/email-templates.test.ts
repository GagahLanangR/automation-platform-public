import { describe, expect, it } from 'vitest';

import type { EmailSettings } from './email-settings';
import { renderEmailTemplate } from './email-templates';

const settings: EmailSettings = {
  enabled: true,
  host: 'smtp.sumopod.com',
  port: 465,
  secure: true,
  username: 'smtp-user',
  password: 'smtp-password',
  fromName: 'NovaAssure',
  fromEmail: 'noreply@novaassure.my.id',
  replyTo: '',
  appUrl: 'https://novaassure.my.id/',
  templateSubjects: {
    welcome: 'Welcome subject',
    workspaceActivated: 'Workspace active subject',
    registrationRejected: 'Registration rejected subject',
    passwordReset: 'Password reset subject',
  },
  templatePreheaders: {
    welcome: 'Welcome preheader',
    workspaceActivated: 'Workspace active preheader',
    registrationRejected: 'Registration rejected preheader',
    passwordReset: 'Password reset preheader',
  },
};

describe('renderEmailTemplate', () => {
  it('renders welcome email with escaped content and app link', () => {
    const rendered = renderEmailTemplate({
      template: 'welcome',
      settings,
      recipientName: '<Admin>',
      loginId: 'admin@novaassure.my.id',
      workspaceCode: 'nova',
      workspaceName: 'Nova <Workspace>',
    });

    expect(rendered.subject).toBe('Welcome subject');
    expect(rendered.text).toContain('admin@novaassure.my.id');
    expect(rendered.html).toContain('Nova &lt;Workspace&gt;');
    expect(rendered.html).toContain('Halo &lt;Admin&gt;');
    expect(rendered.html).toContain('https://novaassure.my.id/');
  });

  it('renders registration rejected email with the rejection reason and re-register CTA', () => {
    const rendered = renderEmailTemplate({
      template: 'registrationRejected',
      settings,
      loginId: 'budi@novaassure.my.id',
      workspaceCode: 'nova',
      workspaceName: 'Nova QA',
      reason: 'Domain email tidak sesuai',
    });

    expect(rendered.subject).toBe('Registration rejected subject');
    expect(rendered.text).toContain('Domain email tidak sesuai');
    expect(rendered.html).toContain('Domain email tidak sesuai');
    expect(rendered.html).toContain('/register');
  });

  it('renders reset password email without exposing password values', () => {
    const rendered = renderEmailTemplate({
      template: 'passwordReset',
      settings,
      loginId: 'qa@novaassure.my.id',
      workspaceCode: 'nova',
    });

    expect(rendered.subject).toBe('Password reset subject');
    expect(rendered.text.toLowerCase()).toContain('password');
    expect(rendered.text).not.toContain('smtp-password');
    expect(rendered.html).not.toContain('smtp-password');
  });
});

import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { EditExistingFileWorkbench } from '@/components/create-scenarios/edit-existing-file-workbench';

describe('EditExistingFileWorkbench', () => {
  it('renders the combined editor page with helper panels intact', () => {
    (globalThis as { React?: typeof React }).React = React;

    const html = renderToStaticMarkup(
      createElement(EditExistingFileWorkbench, {
        workspaceCode: 'democorp',
        projectCode: 'CRM',
        sourceMode: 'remote',
        groups: [],
        openFiles: [],
        activeFilePath: '',
        activeContent: '',
        activeOriginalContent: '',
        dirtyByPath: {},
        activeError: '',
        activeNotice: '',
        loadingActiveFile: false,
        savingActiveFile: false,
        deletingFile: false,
        canDeleteActiveFile: false,
        wordWrapEnabled: true,
        minimapEnabled: false,
        showDiffPanel: false,
        snapshots: [],
        snapshotsLoading: false,
        snapshotsError: '',
        rollbackState: 'idle',
        rollbackMessage: '',
        openByGroup: {},
        onToggleGroup: vi.fn(),
        onSelectFile: vi.fn(),
        onCloseTab: vi.fn(),
        onContentChange: vi.fn(),
        onLoadActiveFile: vi.fn(),
        onSaveActiveFile: vi.fn(),
        onDeleteActiveFile: vi.fn(),
        onToggleWordWrap: vi.fn(),
        onToggleMinimap: vi.fn(),
        onToggleDiffPanel: vi.fn(),
        onLoadSnapshots: vi.fn(),
        onRollbackSnapshot: vi.fn(),
        onActiveSelectionChange: vi.fn(),
        fileKind: 'none',
        saveStatus: 'saved',
        dirtyCount: 0,
        miniAiAction: 'improve_code',
        miniAiInstruction: '',
        miniAssistSelectionPreview: '',
        canApplySuggestionToSelection: false,
        miniAiRunState: 'idle',
        miniAiError: '',
        miniAiResult: null,
        onMiniAiActionChange: vi.fn(),
        onMiniAiInstructionChange: vi.fn(),
        onRunMiniAiAssist: vi.fn(),
        onApplySuggestionToSelection: vi.fn(),
        onReplaceActiveFileWithSuggestion: vi.fn(),
        onInsertSuggestionAtCursor: vi.fn(),
        onAppendSuggestionToFile: vi.fn(),
        onCopySuggestionOnly: vi.fn(),
        onDiscardSuggestion: vi.fn(),
        miniDomHtmlInput: '',
        miniDomAnalyzeState: 'idle',
        miniDomAnalyzeError: '',
        miniDomAnalyzeNotice: '',
        miniDomResult: null,
        miniDomSnippetValueMode: 'runtime',
        miniDomHardcodedFillValue: '',
        miniDomSuggestedSnippet: '',
        onMiniDomHtmlChange: vi.fn(),
        onMiniDomSnippetValueModeChange: vi.fn(),
        onMiniDomHardcodedFillValueChange: vi.fn(),
        onRunMiniDomAnalyze: vi.fn(),
        onInsertMiniDomSnippet: vi.fn(),
        onCopyMiniDomSnippet: vi.fn(),
        onClearMiniDomAnalyze: vi.fn(),
      })
    );

    expect(html).toContain('Panel bantuan');
    expect(html).toContain('File aktif');
    expect(html).toContain('Langkah berikutnya yang disarankan');
    expect(html).toContain('Bantuan cepat');
    expect(html).toContain('Tanya AI');
    expect(html).toContain('Cara memakai Bantuan cepat');
    expect(html).toContain('Paling baik dengan teks terpilih');
    expect(html).toContain('Saran perubahan');
    expect(html).toContain('Bantuan selector halaman');
    expect(html).toContain('Cara mengisi value');
    expect(html).toContain('Sumber data runtime');
    expect(html).toContain('Tanya AI memakai LLM bila tersedia');
    expect(html).toContain('bukan pengganti Review &amp; Publish');
    expect(html).toContain('Ini bukan Review &amp; Publish.');
    expect(html).toContain('Pilih file dari explorer untuk mulai edit.');
    expect(html.indexOf('>Bantuan selector halaman<')).toBeLessThan(html.indexOf('>Bantuan cepat<'));
    expect(html.indexOf('>Bantuan cepat<')).toBeLessThan(html.indexOf('>Saran perubahan<'));
  });
});

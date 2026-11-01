/**
 * Help pages. The text is our own static HTML (rendered with v-html): keep it
 * to <strong>, <em>, <code>, <kbd>, <ul>/<li>, <p>, <table> and the help-tip box.
 * Pages "shortcuts" and "about" are built by HelpDialog itself.
 */
export type HelpPageId =
  | 'start' | 'interface' | 'sessions' | 'terminal' | 'files'
  | 'desktop' | 'security' | 'appearance' | 'shortcuts' | 'about'

export interface HelpBlock {
  title?: string
  html: string
}

export interface HelpPage {
  id: HelpPageId
  title: string
  blocks: HelpBlock[]
}

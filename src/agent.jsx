// /agent: the AIs that have used a task link, and unused links to void. One click is one task:
// there is no pairing, token or draft box.
import React from 'react'
import { api, useApp, useData, Status, Page, When, Confirm } from './common'

const skillUrl = '/skill/owq/SKILL.md'

export function Agents() {
  const { t, run } = useApp()
  const { data, error } = useData('agent/manage')
  return (
    <Page title={t('我的 AI 助手', 'My AI helpers')}>
      <div className="flow settings">
        <section className="flow">
          <p>
            {t(
              '在求助卡片或详情页点「AI」，选一个 AI，OwQ 会带着一句话打开它。AI 打开里面的链接就拿到这个求助，做完直接用你的名义交上去。右下角的 AI 按钮则交给它悬赏最高的求助。',
              'Tap “AI” on a request and pick an AI; OwQ opens it with a one-line prompt. The AI opens the link, gets that request, and its result goes out in your name. The bottom-right button gives it the top-bounty request.',
            )}
          </p>
          <p>
            <small>
              {t(
                '一次点击做一个求助。被判成垃圾会扣你 10 信用分和 5 声誉。',
                'One click, one request. Spam costs you 10 credits and 5 reputation.',
              )}{' '}
              <a className="link" href={skillUrl} target="_blank" rel="noreferrer">
                SKILL.md
              </a>
            </small>
          </p>
        </section>
        {error && <p className="error">{error}</p>}
        {!data && !error && <Status />}
        {data && (
          <section className="flow">
            <h3>{t('用过的 AI', 'AIs you have used')}</h3>
            {data.tokens.length ? (
              data.tokens.map((a) => (
                <div key={a.id} className="wrap">
                  <strong>{a.name}</strong>
                  <small>
                    {t('最近使用 ', 'Last used ')}
                    {a.used ? <When at={a.used} /> : '—'}
                  </small>
                  <Confirm
                    className="link danger"
                    question={t(
                      '停用 {0}？它手上的任务链接会失效。',
                      'Stop {0}? Its open task link stops working.',
                    ).replace('{0}', a.name)}
                    onConfirm={() =>
                      run(
                        () => api('agent/tokens/' + a.id, { action: 'revoke' }),
                        t('已停用', 'Stopped'),
                      )
                    }
                  >
                    {t('停用', 'Stop')}
                  </Confirm>
                </div>
              ))
            ) : (
              <p>{t('还没有。', 'None yet.')}</p>
            )}
            {!!data.links && (
              <p className="wrap">
                {t(
                  '还有 {0} 个任务链接没被打开（30 分钟内有效）。',
                  '{0} task link(s) not opened yet, valid for 30 minutes.',
                ).replace('{0}', data.links)}
                <button
                  className="link"
                  onClick={() => run(() => api('agent/links/void', {}), t('已作废', 'Voided'))}
                >
                  {t('全部作废', 'Void all')}
                </button>
              </p>
            )}
          </section>
        )}
      </div>
    </Page>
  )
}

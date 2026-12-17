import React from 'react'
import { EmbeddedTweet, TweetContainer, TweetBody, TweetMedia, enrichTweet } from 'react-tweet'
import { RemoteImage, PlatformIcon } from './platform-icon'
const components = { AvatarImg: RemoteImage, MediaImg: RemoteImage }
export default function TweetPreview({ tweet, compact }) {
  // The widget renders text segments as HTML. Escape tag delimiters without changing character offsets.
  const safe = {
    ...tweet,
    text: tweet.text.replaceAll('<', '＜'),
    quoted_tweet: tweet.quoted_tweet
      ? { ...tweet.quoted_tweet, text: tweet.quoted_tweet.text.replaceAll('<', '＜') }
      : undefined,
  }
  if (!compact || safe.quoted_tweet) return <EmbeddedTweet tweet={safe} components={components} />
  const data = enrichTweet(safe)
  return (
    <TweetContainer className="tweet-compact">
      <a className="tweet-profile" href={data.url} target="_blank" rel="noreferrer">
        <RemoteImage src={data.user.profile_image_url_https} alt="" />
        <strong>{data.user.name}</strong>
        <small>@{data.user.screen_name}</small>
        <PlatformIcon name="X" />
      </a>
      <TweetBody tweet={data} />
      {data.mediaDetails?.length > 0 && <TweetMedia tweet={data} components={components} />}
    </TweetContainer>
  )
}

from app.limits import BY_KEY, PLATFORMS, analyse, count_chars, truncate


def test_every_platform_is_described():
    assert len(PLATFORMS) >= 6
    for platform in PLATFORMS:
        assert platform.limit > 0
        assert platform.feed_cut <= platform.limit


def test_length_is_counted_per_platform():
    text = "hello"
    assert count_chars(text, BY_KEY["instagram"]) == 5
    assert count_chars(text, BY_KEY["x"]) == 5


def test_x_weights_each_link_as_23_characters():
    text = "look at this https://example.com/a/very/long/path/that/would/be/long otherwise"
    counted = count_chars(text, BY_KEY["x"])
    assert counted == len(text) - len("https://example.com/a/very/long/path/that/would/be/long") + 23


def test_truncate_cuts_on_a_word_boundary():
    text = "the quick brown fox jumps over the lazy dog"
    cut = truncate(text, 20)
    assert cut.endswith("…")
    assert len(cut) <= 21
    assert not cut.startswith(" ")


def test_truncate_leaves_short_text_alone():
    assert truncate("short", 100) == "short"


def test_over_limit_is_blocking():
    result = analyse("x" * 300)
    x = next(p for p in result["platforms"] if p["key"] == "x")
    assert x["over"] is True
    assert x["blocking"]


def test_hashtag_guidance_for_instagram():
    result = analyse(" ".join(f"#tag{i}" for i in range(31)))
    ig = next(p for p in result["platforms"] if p["key"] == "instagram")
    assert ig["hashtags"] == 31
    assert any("hashtags" in message for message in ig["advisory"])


def test_shouting_warning():
    result = analyse("THIS IS A VERY LOUD POST WITH MANY CAPITALISED WORDS IN IT")
    x = next(p for p in result["platforms"] if p["key"] == "x")
    assert any("shouting" in message for message in x["advisory"])


def test_links_and_mentions_are_surfaced_once():
    result = analyse("hi @friend see https://example.com/x")
    assert result["urls"] == ["https://example.com/x"]
    assert result["mentions"] == ["friend"]


def test_feed_cut_drives_the_seemore_marker():
    text = "word " * 100
    result = analyse(text)
    linkedin = next(p for p in result["platforms"] if p["key"] == "linkedin")
    assert linkedin["truncated"] is True
    assert len(linkedin["feedText"]) < len(text)


def test_reels_capable_platforms_are_marked():
    result = analyse("hi")
    reels = {p["key"] for p in result["platforms"] if p["reels"]}
    assert reels == {"instagram", "facebook", "tiktok"}


def test_empty_post_is_not_an_error():
    result = analyse("")
    assert result["chars"] == 0
    assert all(p["chars"] == 0 for p in result["platforms"])

import struct

import pytest

from sensepath_runtime.adapters.vosk_words import ClosedList

#: The graph of the Ukrainian small model takes other numbers for the words than its own list of words gives them.
WORDS = {"<eps>": 0, "знайди": 1, "ключі": 2, "стоп": 3, "що": 4}
TAKES = {1: 3, 2: 1, 3: 4, 4: 2}  # number in the list of words -> number at the input of the graph


def model(folder, kind="const", takes=TAKES, padded=False):
    """A model folder with Gr.fst as OpenFst writes it: one state for every arc."""
    graph = folder / "graph"
    graph.mkdir(parents=True)
    (graph / "words.txt").write_text("".join(f"{word} {number}\n" for word, number in WORDS.items()), encoding="utf-8")
    arcs = [struct.pack("<iifi", given, number, 0.5, 0) for number, given in takes.items()]
    text = lambda value: struct.pack("<i", len(value)) + value.encode()  # noqa: E731
    head = struct.pack("<i", 2125659606) + text(kind) + text("standard")
    head += struct.pack("<iiQqqq", 2, 4 if padded else 0, 0, 0, len(arcs), len(arcs))
    pad = lambda body: body + b"\0" * (-len(body) % 16) if padded else body  # noqa: E731
    if kind == "const":
        states = b"".join(struct.pack("<fIIII", 0, place, 1, 0, 0) for place in range(len(arcs)))
        body = pad(pad(head) + states) + b"".join(arcs)
    else:
        body = head + b"".join(struct.pack("<fq", 0, 1) + arc for arc in arcs)
    (graph / "Gr.fst").write_bytes(body)
    return folder


@pytest.mark.parametrize(("kind", "padded"), [("const", False), ("const", True), ("vector", False)])
def test_words_are_handed_over_as_the_graph_knows_them_and_come_back(tmp_path, kind, padded):
    closed = ClosedList.of(model(tmp_path, kind, padded=padded), ("знайди ключі", "стоп"))

    assert closed.phrases == ["стоп знайди", "що"]
    assert closed.heard("стоп знайди") == "знайди ключі"
    assert closed.heard("що") == "стоп"


def test_a_piece_or_a_heap_of_phrases_is_not_a_command(tmp_path):
    closed = ClosedList.of(model(tmp_path), ("знайди ключі", "стоп"))

    assert closed.heard("що стоп знайди") == ""
    assert closed.heard("[unk]") == ""
    assert closed.heard("") == ""


def test_phrases_with_words_the_model_does_not_know_are_left_out(tmp_path):
    closed = ClosedList.of(model(tmp_path), ("вимкнись", "стоп", "знайди вимкнись"))

    assert closed.phrases == ["що"]


def test_a_model_with_the_same_numbers_on_both_sides_needs_no_translation(tmp_path):
    closed = ClosedList.of(model(tmp_path, takes={n: n for n in TAKES}), ("знайди ключі",))

    assert closed.phrases == ["знайди ключі"]


def test_a_model_that_cannot_take_a_list_listens_as_before(tmp_path):
    (tmp_path / "graph").mkdir()
    (tmp_path / "graph" / "words.txt").write_text("стоп 1\n", encoding="utf-8")

    assert ClosedList.of(tmp_path, ("стоп",)) is None  # a large model: one graph that cannot be narrowed


@pytest.mark.parametrize("kind", ["ngram", "compact"])
def test_an_unknown_kind_of_graph_listens_as_before(tmp_path, kind):
    assert ClosedList.of(model(tmp_path, kind), ("стоп",)) is None


def test_a_cut_off_file_listens_as_before(tmp_path):
    folder = model(tmp_path)
    file = folder / "graph" / "Gr.fst"
    file.write_bytes(file.read_bytes()[:-10])

    assert ClosedList.of(folder, ("стоп",)) is None


def test_nothing_known_listens_as_before(tmp_path):
    assert ClosedList.of(model(tmp_path), ("вимкнись",)) is None

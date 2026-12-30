def _raise(error):
    raise error


def _skip(error):
    pass


POLICIES = {None: _skip, "raise": _raise, "skip": _skip}


def resolve(on_invalid):
    return on_invalid if callable(on_invalid) else POLICIES[on_invalid]

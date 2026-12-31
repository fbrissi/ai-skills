class InvalidRow(ValueError):
    def __init__(self, line, column):
        super().__init__(f"Line {line}: the value of {column!r} is not valid")
        self.line = line
        self.column = column

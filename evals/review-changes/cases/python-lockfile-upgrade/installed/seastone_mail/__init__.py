from email.message import EmailMessage


class Mailer:
    def __init__(self, connection, sender, addresses):
        self._connection = connection
        self._sender = sender
        self._addresses = addresses

    def send(self, recipient, subject, text):
        message = EmailMessage()
        message["From"] = self._sender
        message["To"] = self._addresses[recipient]
        message["Subject"] = subject
        message.set_content(text)
        self._connection.send_message(message)

<?php

declare(strict_types=1);

namespace Fernway\CourierQueue;

final class Dispatcher
{
    public function __construct(private readonly Transport $transport)
    {
    }

    public function dispatch(Message $message, int $attempts = 3): void
    {
        $this->transport->push(Envelope::wrap($message, $attempts));
    }
}

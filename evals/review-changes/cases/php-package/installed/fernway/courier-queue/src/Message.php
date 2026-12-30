<?php

declare(strict_types=1);

namespace Fernway\CourierQueue;

final readonly class Message
{
    public function __construct(public string $target, public string $body)
    {
    }
}
